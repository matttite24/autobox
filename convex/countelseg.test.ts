import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { armarFactura, fechaEcuador } from "./countelseg/calculo";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setup(ambiente: "PRUEBAS" | "PRODUCCION" = "PRODUCCION") {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email: "duena@taller.com" });
    const orgId = await ctx.db.insert("organizations", { name: "Uno" });
    await ctx.db.insert("memberships", { userId, orgId, role: "owner" });
    const workerId = await ctx.db.insert("users", { email: "empleado@taller.com" });
    await ctx.db.insert("memberships", { userId: workerId, orgId, role: "member" });
    const clientId = await ctx.db.insert("clients", { orgId, name: "Ana Paz", documentId: "0102030405", type: "Cliente" });
    const saleId = await ctx.db.insert("sales", {
      orgId, number: 7, clientId, clientName: "Ana Paz", status: "Completada",
      items: [{ id: "1", type: "part", description: "Aceite", quantity: 2, unitPrice: 10, total: 20 }],
      payments: [{ id: "p", amount: 23, method: "Efectivo", date: 0 }],
      createdAt: 0, updatedAt: 0,
    } as never);
    return { userId, workerId, orgId, saleId };
  });
  const owner = t.withIdentity({ subject: `${ids.userId}|s` });
  const worker = t.withIdentity({ subject: `${ids.workerId}|s` });
  const datos = { orgId: ids.orgId, ambiente, establecimiento: "001", puntoEmision: "001" };
  const cuentaId = await owner.mutation(api.countelseg.publico.guardarCuenta, { ...datos, nombre: "Principal", ruc: "1790000000001", token: "secreto" });
  const emitir = (cuenta = cuentaId) => worker.mutation(api.countelseg.publico.emitir, { sourceType: "venta", sourceId: ids.saleId, cuentaId: cuenta });
  const factura = () => t.run((ctx) => ctx.db.query("countelseg_invoices").collect());
  const venta = () => t.run((ctx) => ctx.db.get(ids.saleId));
  return { t, owner, worker, emitir, factura, venta, cuentaId, datos, ...ids };
}

const respuesta = (status: number, body: unknown) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

test("el token no vuelve al navegador y solo el propietario configura", async () => {
  const { worker, orgId, datos } = await setup();
  const config = await worker.query(api.countelseg.publico.cuentas, { orgId });
  expect(JSON.stringify(config)).not.toContain("secreto");
  expect(config).toMatchObject({ cuentas: [{ nombre: "Principal", hasToken: true }], isOwner: false });
  await expect(worker.mutation(api.countelseg.publico.guardarCuenta, { ...datos, nombre: "Otra", ruc: "0990000000001", token: "x" })).rejects.toThrow("propietario");
});

test("doble clic y doble ejecución: un solo POST; en producción sin referencia", async () => {
  const { t, emitir, factura, venta } = await setup();
  const post = vi.fn(async () => respuesta(202, { result: "ok", id: 15, serie: "001001", numero: "000000001", total: 23 }));
  vi.stubGlobal("fetch", post);
  const id = await emitir();
  expect(await emitir()).toBe(id);
  await t.action(internal.countelseg.facturas.enviar, { id });
  await t.action(internal.countelseg.facturas.enviar, { id });
  expect(post).toHaveBeenCalledTimes(1);
  const init = (post.mock.calls[0] as unknown as [string, RequestInit])[1];
  expect(init.headers).not.toHaveProperty("Idempotency-Key");
  expect(JSON.parse(init.body as string)).not.toHaveProperty("referencia");
  expect((await factura())[0]).toMatchObject({ estado: "PENDIENTE", apiId: 15 });
  expect((await venta())?.facturacionStatus).toBe("enviada");
});

test.each([
  ["500", () => respuesta(500, { result: "fail" })],
  ["502 con HTML", () => respuesta(502, "<html>")],
  ["202 sin id", () => respuesta(202, { result: "ok" })],
  ["corte de red", () => Promise.reject(new Error("timeout"))],
])("%s queda INCIERTA, sin segundo POST", async (_, reply) => {
  const { t, emitir, factura, venta, owner } = await setup();
  const post = vi.fn(reply as () => Promise<Response>);
  vi.stubGlobal("fetch", post);
  const id = await emitir();
  await t.action(internal.countelseg.facturas.enviar, { id });
  vi.advanceTimersByTime(60 * 60 * 1000);
  await t.mutation(internal.countelseg.facturas.procesarVencidas, {});
  expect(await emitir()).toBe(id);
  expect(post).toHaveBeenCalledTimes(1);
  expect((await factura())[0].estado).toBe("INCIERTA");
  expect((await venta())?.facturacionStatus).toBe("enviando");
  // Solo al descartarla tras revisar se puede intentar de nuevo
  await owner.mutation(api.countelseg.publico.descartar, { id, nota: "No aparece en el portal" });
  expect(await emitir()).not.toBe(id);
});

test("rechazo confirmado permite otro intento; interrumpido queda INCIERTA", async () => {
  const { t, emitir, factura } = await setup();
  vi.stubGlobal("fetch", vi.fn(async () => respuesta(409, { result: "fail", mensaje: "Sin cupo" })));
  const first = await emitir();
  await t.action(internal.countelseg.facturas.enviar, { id: first });
  expect((await factura())[0]).toMatchObject({ estado: "RECHAZADA", mensaje: "Sin cupo" });
  const second = await emitir();
  expect(second).not.toBe(first);
  await t.mutation(internal.countelseg.facturas.reclamar, { id: second });
  vi.advanceTimersByTime(10 * 60 * 1000);
  await t.mutation(internal.countelseg.facturas.procesarVencidas, {});
  expect((await factura())[1].estado).toBe("INCIERTA");
});

test("autorizada con error de correo: guarda PDF y XML; las pruebas no marcan la venta", async () => {
  const { t, emitir, factura, venta } = await setup("PRUEBAS");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/factura")) return respuesta(202, { result: "ok", id: 3, total: 23, ambiente: "PRUEBAS" });
    if (url.endsWith("/estado")) return respuesta(200, { estado: "ERROR_CORREO", clave_acceso: "123" });
    return respuesta(200, "archivo");
  }));
  const id = await emitir();
  await t.action(internal.countelseg.facturas.enviar, { id });
  await t.action(internal.countelseg.facturas.consultar, { id });
  const [f] = await factura();
  expect(f).toMatchObject({ estado: "ERROR_CORREO", claveAcceso: "123" });
  expect(f.pdfId && f.xmlId).toBeTruthy();
  expect((await venta())?.facturacionStatus).toBeUndefined();
});

test("armado: fecha de Ecuador, rebajas en porcentaje, consumidor final y pagos", () => {
  expect(fechaEcuador(Date.UTC(2026, 2, 6, 3, 0))).toBe("2026-03-05");
  const base = { establecimiento: "001", puntoEmision: "001", ahora: 0, tasaIva: 15, referencia: "VTA-0001", lineas: [{ description: "Mano de obra", quantity: 1, unitPrice: 20, total: 18 }], pagos: [{ method: "Transferencia", amount: 20.7 }] };
  const { payload, total } = armarFactura({ ...base, cliente: { name: "Ana", documentId: "0102030405001" } });
  expect(total).toBe(20.7);
  expect(payload.items[0]).toMatchObject({ precio: 20, descuento: 10, codigo_iva: 4 });
  expect(payload.items[0].codigo_principal).toMatch(/^SRV-/);
  expect(payload.cliente.tipo_identificacion).toBe("04");
  expect(payload.pagos[0].forma_pago).toBe("20");
  expect(() => armarFactura({ ...base, pagos: [] })).toThrow("sumar el total");
  expect(() => armarFactura({ ...base, lineas: [{ description: "x", quantity: 1, unitPrice: 60, total: 60 }], pagos: [{ method: "Efectivo", amount: 69 }] })).toThrow("se requiere la cédula o RUC");
});

async function autorizada(cliente?: string) {
  const s = await setup("PRUEBAS");
  if (cliente === "final") await s.t.run(async (ctx) => { const v = await ctx.db.get(s.saleId); await ctx.db.patch(v!.clientId!, { documentId: undefined }); });
  const posts: { headers: Record<string, string>; body: any }[] = [];
  const nota = { reply: () => respuesta(202, { result: "ok", id: 90, total: 11.5 }) as Response | Promise<Response> };
  let registradas: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith("/factura")) return respuesta(202, { result: "ok", id: 3, total: 23, ambiente: "PRUEBAS" });
    if (url.endsWith("/factura/3/estado")) return respuesta(200, { estado: "AUTORIZADO" });
    if (url.endsWith("/disponible")) return respuesta(200, { puede_emitir: true, saldo_acreditable: 23, lineas: [{ detalle_id: 8, codigo_principal: "x", cantidad_disponible: 2 }], notas_credito: registradas });
    if (url.endsWith("/nota-credito")) {
      posts.push({ headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
      return nota.reply();
    }
    return respuesta(200, "archivo");
  }));
  const invoiceId = await s.emitir();
  await s.t.action(internal.countelseg.facturas.enviar, { id: invoiceId });
  await s.t.action(internal.countelseg.facturas.consultar, { id: invoiceId });
  const emitirNota = (cantidad = 1) => s.owner.action(api.countelseg.notas.emitir, { invoiceId, motivo: "Devolución", devolucionTotal: false, lineas: [{ detalleId: 8, cantidad }] });
  const notas = () => s.t.run((ctx) => ctx.db.query("countelseg_credit_notes").collect());
  return { ...s, invoiceId, emitirNota, notas, posts, nota, setRegistradas: (r: unknown[]) => (registradas = r) };
}

test("nota de crédito: valida cantidades, va sin precios y no admite dos a la vez", async () => {
  const { t, emitirNota, notas, posts } = await autorizada();
  await expect(emitirNota(3)).rejects.toThrow("supera");
  await emitirNota();
  await expect(emitirNota()).rejects.toThrow("en proceso");
  const [n] = await notas();
  await t.action(internal.countelseg.notas.enviar, { id: n._id });
  await t.action(internal.countelseg.notas.enviar, { id: n._id });
  expect(posts).toHaveLength(1);
  expect(posts[0].body).toMatchObject({ factura_id: 3, items: [{ detalle_id: 8, cantidad: 1 }], referencia: n.referencia });
  expect(posts[0].headers["Idempotency-Key"]).toBe(n.referencia);
  expect(JSON.stringify(posts[0].body)).not.toContain("precio");
  expect((await notas())[0]).toMatchObject({ estado: "PENDIENTE", apiId: 90 });
});

test("una nota queda por revisar hasta que alguien confirma stock y dinero", async () => {
  const { worker, owner, invoiceId, emitirNota } = await autorizada();
  const id = await emitirNota();
  const ver = () => worker.query(api.countelseg.notas.deFactura, { invoiceId });
  expect((await ver())[0]).toMatchObject({ porRevisar: true, devuelto: [{ cantidad: 1 }] });
  await expect(worker.mutation(api.countelseg.notas.marcarRevisada, { id })).rejects.toThrow("administrador");
  await owner.mutation(api.countelseg.notas.marcarRevisada, { id });
  expect((await ver())[0].porRevisar).toBe(false);
});

test("consumidor final no admite nota de crédito", async () => {
  const { emitirNota } = await autorizada("final");
  await expect(emitirNota()).rejects.toThrow("consumidor final");
});

test("nota dudosa: se reenvía con la misma referencia solo si consta que no está", async () => {
  const { t, owner, emitirNota, notas, posts, nota, setRegistradas } = await autorizada();
  nota.reply = () => respuesta(409, { result: "fail", mensaje: "Referencia en proceso" });
  await emitirNota();
  const [n] = await notas();
  await t.action(internal.countelseg.notas.enviar, { id: n._id });
  expect((await notas())[0].estado).toBe("INCIERTA");
  setRegistradas([{ id: 1 }]); // sin referencia: no se puede saber
  await expect(owner.action(api.countelseg.notas.verificar, { id: n._id })).rejects.toThrow("No se puede saber");
  setRegistradas([]);
  nota.reply = () => respuesta(200, { repetida: true, id: 91 });
  await owner.action(api.countelseg.notas.verificar, { id: n._id });
  await t.action(internal.countelseg.notas.enviar, { id: n._id });
  expect(posts[1].body.referencia).toBe(posts[0].body.referencia);
  expect((await notas())[0]).toMatchObject({ estado: "PENDIENTE", apiId: 91 });
});

test("con dos RUC se envía con el token elegido, la venta lo guarda y no se factura dos veces", async () => {
  const { t, owner, emitir, factura, venta, cuentaId, datos, orgId } = await setup();
  const segunda = await owner.mutation(api.countelseg.publico.guardarCuenta, { ...datos, nombre: "Segunda", ruc: "0990000000001", token: "otro-token" });
  // La clave trae un RUC distinto al de la cuenta: debe avisar
  const clave = `24122026011790000000001${"0".repeat(26)}`;
  const post = vi.fn(async (_url: string, _init: RequestInit) => respuesta(202, { result: "ok", id: 15, total: 23, clave_acceso: clave }));
  vi.stubGlobal("fetch", post);
  const id = await emitir(segunda);
  await t.action(internal.countelseg.facturas.enviar, { id });
  expect(post.mock.calls[0][1].headers).toMatchObject({ Authorization: "Bearer otro-token" });
  expect(await venta()).toMatchObject({ facturacionCuentaId: segunda, facturacionCuenta: "Segunda · 0990000000001" });
  expect((await factura())[0].mensaje).toContain("ALERTA");
  expect(await emitir(cuentaId)).toBe(id);
  await expect(owner.mutation(api.countelseg.publico.guardarCuenta, { ...datos, cuentaId: segunda, nombre: "Segunda", ruc: "1790000000001" })).rejects.toThrow("ya tiene facturas");
  // Quitarla la oculta, pero conserva el token para seguir la factura
  await owner.mutation(api.countelseg.publico.quitarCuenta, { cuentaId: segunda });
  expect((await owner.query(api.countelseg.publico.cuentas, { orgId })).cuentas).toHaveLength(1);
  expect(await t.query(internal.countelseg.facturas.credenciales, { cuentaId: segunda })).toMatchObject({ token: "otro-token" });
});

test("armado: una orden a crédito factura el saldo a plazo, en días", () => {
  const ahora = Date.UTC(2026, 0, 1, 15);
  const base = { establecimiento: "001", puntoEmision: "001", ahora, tasaIva: 15, referencia: "OT-0001", cliente: { name: "Ana", documentId: "0102030405" }, lineas: [{ description: "Trabajo", quantity: 1, unitPrice: 100, total: 100 }] };
  const { payload } = armarFactura({ ...base, pagos: [{ method: "Efectivo", amount: 15 }], credito: { dueDate: ahora + 30 * 86400000 } });
  expect(payload.pagos).toEqual([
    { forma_pago: "01", total: 15, plazo: 0, tiempo: 1 },
    { forma_pago: "20", total: 100, plazo: 30, tiempo: 1 },
  ]);
  expect(() => armarFactura({ ...base, pagos: [] })).toThrow("sumar el total");
});

test("no se factura un documento sin completar", async () => {
  const { t, emitir, saleId } = await setup();
  await t.run((ctx) => ctx.db.patch(saleId, { status: "Pendiente" }));
  await expect(emitir()).rejects.toThrow("Completa la venta");
});

test("una cédula con guiones o espacios se envía como cédula", () => {
  const datos = { establecimiento: "001", puntoEmision: "001", ahora: 0, tasaIva: 15, referencia: "x", lineas: [{ description: "a", quantity: 1, unitPrice: 20, total: 20 }], pagos: [{ method: "Efectivo", amount: 23 }] };
  for (const documentId of ["010203040-5", "01 0203 0405"]) {
    expect(armarFactura({ ...datos, cliente: { name: "Ana", documentId } }).payload.cliente).toMatchObject({ identificacion: "0102030405", tipo_identificacion: "05" });
  }
  expect(armarFactura({ ...datos, cliente: { name: "Ana", documentId: "AB-12345" } }).payload.cliente).toMatchObject({ identificacion: "AB-12345", tipo_identificacion: "06" });
});

test("el motivo del rechazo del SRI queda en la factura", async () => {
  const { t, emitir, factura } = await setup();
  vi.stubGlobal("fetch", vi.fn(async (url: string) =>
    url.endsWith("/factura") ? respuesta(202, { result: "ok", id: 4, total: 23 }) : respuesta(200, { estado: "ERROR", mensaje_sri: "RUC no existe" }),
  ));
  const id = await emitir();
  await t.action(internal.countelseg.facturas.enviar, { id });
  await t.action(internal.countelseg.facturas.consultar, { id });
  expect((await factura())[0]).toMatchObject({ estado: "ERROR", mensaje: "RUC no existe" });
});

test("solo propietario o administrador emite notas de crédito", async () => {
  const { t, emitir, worker } = await setup();
  vi.stubGlobal("fetch", vi.fn(async () => respuesta(202, { result: "ok", id: 5, total: 23 })));
  const id = await emitir();
  await t.action(internal.countelseg.facturas.enviar, { id });
  await expect(worker.action(api.countelseg.notas.disponible, { invoiceId: id })).rejects.toThrow("administrador");
});

test("orden histórica en «Listo»: se factura con la forma de pago elegida, una sola vez", async () => {
  const { t, owner, worker, orgId, cuentaId } = await setup();
  const base = { number: "ODS-7", date: 1, status: "Listo", closed: true, customerName: "Ana", plate: "", vehicleName: "", total: 23, paid: 0, items: [{ kind: "service" as const, name: "Escaneo", quantity: 1, unit: "uds", unitPrice: 23 }] };
  await owner.mutation(api.legacyOrders.importBatch, { orgId, orders: [base, { ...base, number: "ODS-8", status: "Pend. de Pago", closed: false }, { ...base, number: "ODS-9", total: 20 }] });
  const id = async (number: string) => (await t.run((ctx) => ctx.db.query("legacy_orders").collect())).find((o) => o.number === number)!._id;
  const emitir = async (number: string, metodo?: "Efectivo") => worker.mutation(api.countelseg.publico.emitir, { sourceType: "historica", sourceId: await id(number), cuentaId, metodo });

  await expect(emitir("ODS-8", "Efectivo")).rejects.toThrow("Listo");
  await expect(emitir("ODS-9", "Efectivo")).rejects.toThrow("Las líneas suman");
  await expect(emitir("ODS-7")).rejects.toThrow("forma de pago");
  const facturaId = await emitir("ODS-7", "Efectivo");
  expect(await emitir("ODS-7", "Efectivo")).toBe(facturaId);

  const factura = await t.run((ctx) => ctx.db.get(facturaId));
  expect(JSON.parse(factura!.payload)).toMatchObject({ items: [{ precio: 20, cantidad: 1 }], pagos: [{ forma_pago: "01", total: 23 }], observacion: "ODS-7" });
  const marcada = await id("ODS-7");
  expect(await t.run((ctx) => ctx.db.get(marcada))).toMatchObject({ facturacionStatus: "enviando" });
  // Reimportar o borrar el historial no pierde la marca de facturada
  await owner.mutation(api.legacyOrders.importBatch, { orgId, orders: [base] });
  await owner.mutation(api.legacyOrders.removeBatch, { orgId });
  expect(await t.run((ctx) => ctx.db.query("legacy_orders").collect())).toMatchObject([{ number: "ODS-7", facturacionStatus: "enviando" }]);
});
