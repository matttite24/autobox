/// <reference types="vite/client" />
import mcpTest from "@convex-dev/mcp/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { mcp } from "./mcp";
import { MCP_GUIDE } from "./lib/mcpGuide";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const SITE = "https://taller.example.convex.site";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

// Antes de importar el servidor: las lee al cargarse
vi.hoisted(() => {
  process.env.CONVEX_SITE_URL = "https://taller.example.convex.site";
  process.env.MCP_CONSENT_URL = "https://app.example.com/conectar";
});

async function setup() {
  const t = convexTest(schema, modules);
  mcpTest.register(t);
  rateLimiterTest.register(t);
  const ids = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert("users", { name: "Dueña" });
    const memberId = await ctx.db.insert("users", { name: "Miembro" });
    const orgId = await ctx.db.insert("organizations", { name: "Taller Uno" });
    const otherOrgId = await ctx.db.insert("organizations", { name: "Taller Ajeno" });
    await ctx.db.insert("memberships", { userId: ownerId, orgId, role: "owner" });
    await ctx.db.insert("memberships", { userId: memberId, orgId, role: "member" });
    return { ownerId, memberId, orgId, otherOrgId };
  });
  const as = (userId: string) => t.withIdentity({ subject: `${userId}|s` });
  return { t, owner: as(ids.ownerId), member: as(ids.memberId), ...ids };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Lo que hace Claude: se registra y abre la autorización con PKCE. */
async function startConnection(t: Setup["t"], scope?: string) {
  const registration = await t.fetch("/mcp/oauth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_name: "Claude", redirect_uris: [REDIRECT] }),
  });
  const { client_id: clientId } = await registration.json();
  const verifier = "v".repeat(64);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const query = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(scope ? { scope } : {}),
  });
  const page = await t.fetch(`/mcp/oauth/authorize?${query}`, { method: "GET" });
  const requestId = new URL(page.headers.get("Location")!).searchParams.get("request")!;
  return { clientId, verifier, requestId };
}

async function token(t: Setup["t"], c: Awaited<ReturnType<typeof startConnection>>, redirectUrl: string) {
  const response = await t.fetch("/mcp/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: new URL(redirectUrl).searchParams.get("code")!,
      client_id: c.clientId,
      redirect_uri: REDIRECT,
      code_verifier: c.verifier,
    }).toString(),
  });
  return (await response.json()).access_token as string;
}

async function connect(s: Setup) {
  const c = await startConnection(s.t);
  await s.owner.mutation(api.mcpAccess.chooseWorkshop, { requestId: c.requestId, orgId: s.orgId });
  const { redirectUrl } = await s.owner.action(api.mcp.authorize, { requestId: c.requestId, approve: true });
  return token(s.t, c, redirectUrl!);
}

const callMiTaller = (t: Setup["t"], accessToken: string) => call(t, accessToken, "mi_taller");

async function call(t: Setup["t"], accessToken: string, name: string, args: Record<string, unknown> = {}) {
  const response = await t.fetch("/mcp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  return (await response.json()).result;
}

describe("asistente (MCP)", () => {
  test("sin token responde 401 e indica dónde autorizarse", async () => {
    const { t } = await setup();
    const response = await t.fetch("/mcp", { method: "POST", body: "{}" });
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(`${SITE}/.well-known/oauth-protected-resource/mcp`);
  });

  test("el propietario autoriza, ve solo ese taller y pierde el acceso al dejar de serlo", async () => {
    const s = await setup();
    const c = await startConnection(s.t);
    await s.owner.mutation(api.mcpAccess.chooseWorkshop, { requestId: c.requestId, orgId: s.orgId });
    const { redirectUrl } = await s.owner.action(api.mcp.authorize, { requestId: c.requestId, approve: true });
    const accessToken = await token(s.t, c, redirectUrl!);

    expect(JSON.parse((await callMiTaller(s.t, accessToken)).content[0].text)).toMatchObject({ taller: "Taller Uno", rol: "owner" });

    await s.t.run(async (ctx) => {
      for (const m of await ctx.db.query("memberships").collect()) {
        if (m.userId === s.ownerId) await ctx.db.delete(m._id);
      }
    });
    expect((await callMiTaller(s.t, accessToken)).isError).toBe(true);
  });

  test("no se puede elegir un taller ajeno, ni autorizar un miembro", async () => {
    const s = await setup();
    const { requestId } = await startConnection(s.t);
    await expect(s.owner.mutation(api.mcpAccess.chooseWorkshop, { requestId, orgId: s.otherOrgId })).rejects.toThrow("propietario");
    await expect(s.member.mutation(api.mcpAccess.chooseWorkshop, { requestId, orgId: s.orgId })).rejects.toThrow("propietario");
  });

  test("un administrador conecta, pero no cambia los permisos y pierde el acceso al bajar a miembro", async () => {
    const s = await setup();
    const setRole = (role: "admin" | "member") =>
      s.t.run(async (ctx) => {
        for (const m of await ctx.db.query("memberships").collect()) {
          if (m.userId === s.memberId) await ctx.db.patch(m._id, { role });
        }
      });
    await setRole("admin");
    const c = await startConnection(s.t);
    await s.member.mutation(api.mcpAccess.chooseWorkshop, { requestId: c.requestId, orgId: s.orgId });
    const { redirectUrl } = await s.member.action(api.mcp.authorize, { requestId: c.requestId, approve: true });
    const accessToken = await token(s.t, c, redirectUrl!);
    expect(JSON.parse((await callMiTaller(s.t, accessToken)).content[0].text)).toMatchObject({ taller: "Taller Uno", rol: "admin" });

    await expect(s.member.mutation(api.mcpAccess.setMoney, { orgId: s.orgId, enabled: true })).rejects.toThrow("propietario");
    await expect(s.member.mutation(api.mcpAccess.setInvoicing, { orgId: s.orgId, enabled: true })).rejects.toThrow("propietario");

    await setRole("member");
    expect((await callMiTaller(s.t, accessToken)).isError).toBe(true);
  });

  test("autorizar sin elegir taller no da acceso a ningún dato", async () => {
    const s = await setup();
    const c = await startConnection(s.t);
    const { redirectUrl } = await s.member.action(api.mcp.authorize, { requestId: c.requestId, approve: true });
    expect((await callMiTaller(s.t, await token(s.t, c, redirectUrl!))).isError).toBe(true);
  });

  test("las herramientas declaran permiso y si modifican datos", () => {
    expect(mcp.lint()).toEqual([]);
  });

  test("consulta el taller conectado y nada de otro, ni el PIN", async () => {
    const s = await setup();
    const data = await s.t.run(async (ctx) => {
      const make = async (orgId: typeof s.orgId, name: string, plate: string) => {
        const clientId = await ctx.db.insert("clients", { orgId, name, documentId: "1600123456" });
        const vehicleId = await ctx.db.insert("vehicles", { orgId, clientId, plate, make: "Chevrolet", model: "Aveo", pin: "9999" });
        const orderId = await ctx.db.insert("work_orders", {
          orgId, clientId, vehicleId, number: 1, status: "Pendiente", symptoms: "Ruido al frenar", taxRate: 15,
          items: [{ id: "a", type: "labor", description: "Frenos", quantity: 1, unitPrice: 100, total: 100 }],
          createdAt: Date.now(), updatedAt: Date.now(),
        });
        return { clientId, vehicleId, orderId };
      };
      return { mine: await make(s.orgId, "Leonardo Propio", "PCL-1791"), theirs: await make(s.otherOrgId, "Leonardo Ajeno", "XYZ-0001") };
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await call(s.t, accessToken, name, args);
      return { error: result.isError === true, text: result.content[0].text as string };
    };

    for (const [name, args] of [
      ["revisar_taller", {}],
      ["buscar", { texto: "leonardo" }],
      ["buscar", { texto: "ORD-0001" }],
      ["ver_cliente", { id: data.mine.clientId }],
      ["ver_vehiculo", { placa: "pcl1791" }],
      ["listar_ordenes", {}],
      ["ver_orden", { numero: "ORD-0001" }],
      ["ver_almacen", {}],
      ["resumen_ventas", {}],
      ["ver_caja_y_bancos", {}],
    ] as const) {
      const { error, text } = await ask(name, args);
      expect(error, `${name}: ${text}`).toBe(false);
      if (name !== "ver_almacen" && name !== "resumen_ventas" && name !== "ver_caja_y_bancos") expect(text, name).toContain("Leonardo Propio");
      expect(text, name).not.toContain("Ajeno");
      expect(text, name).not.toContain("9999");
    }
    expect(JSON.parse((await ask("ver_orden", { id: data.mine.orderId })).text)).toMatchObject({ saldo: 115, total: 115 });

    for (const [name, args] of [
      ["ver_cliente", { id: data.theirs.clientId }],
      ["ver_vehiculo", { id: data.theirs.vehicleId }],
      ["ver_vehiculo", { placa: "XYZ0001" }],
      ["ver_orden", { id: data.theirs.orderId }],
    ] as const) {
      expect((await ask(name, args)).error, name).toBe(true);
    }
  });

  test("almacén, ventas y caja: cifras del taller conectado", async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      for (const [orgId, name, price] of [[s.orgId, "Pastillas", 100], [s.otherOrgId, "Ajeno", 700]] as const) {
        const categoryId = await ctx.db.insert("categories", { orgId, name: "c" });
        await ctx.db.insert("inventory", { orgId, name, code: "P1", categoryId, quantity: 0, minQuantity: 2, costPrice: 5, salePrice: price, status: "Activo", createdAt: 0, updatedAt: 0, searchText: name.toLowerCase() });
        const clientId = await ctx.db.insert("clients", { orgId, name });
        await ctx.db.insert("work_orders", {
          orgId, clientId, number: 1, status: "Completada", completedAt: Date.now(), taxRate: 15,
          items: [{ id: "a", type: "labor", description: "T", quantity: 1, unitPrice: price, total: price }],
          payments: [{ id: "p", amount: 15, method: "Efectivo", date: Date.now() }],
          createdAt: Date.now(), updatedAt: Date.now(),
        });
        await ctx.db.insert("banks", { orgId, name: `Banco ${name}`, currentBalance: price * 10, status: "Activo", createdAt: 0, updatedAt: 0 });
      }
    });
    const accessToken = await connect(s);
    const ask = async (name: string) => JSON.parse((await call(s.t, accessToken, name)).content[0].text);

    expect(await ask("ver_almacen")).toMatchObject({ productosActivos: 1, agotados: 1 });
    expect(await ask("resumen_ventas")).toMatchObject({ total: { cantidad: 1, sinIva: 100, conIva: 115 } });
    expect(await ask("ver_caja_y_bancos")).toMatchObject({ totalBancos: 1000, porCobrar: { suma: 100, total: 1 }, porPagar: { suma: 0 } });
  });

  test("registra cada consulta, limita las seguidas y desconectar corta el acceso", async () => {
    const s = await setup();
    const accessToken = await connect(s);
    for (let i = 0; i < 60; i++) await call(s.t, accessToken, "ver_almacen");
    const limited = await call(s.t, accessToken, "ver_almacen");
    expect(limited.content[0].text).toContain("Demasiadas consultas");
    expect((await s.owner.query(api.mcpLog.recent, { orgId: s.orgId })).length).toBe(30);
    expect(await s.member.query(api.mcpLog.recent, { orgId: s.orgId })).toEqual([]);

    const [connection] = await s.owner.query(api.mcp.listConnections, {});
    expect(await s.owner.query(api.mcpAccess.workshopClients, { orgId: s.orgId })).toEqual([connection.clientId]);
    await s.owner.mutation(api.mcp.revokeConnection, { id: connection.id });
    const response = await s.t.fetch("/mcp", { method: "POST", headers: { Authorization: `Bearer ${accessToken}` }, body: "{}" });
    expect(response.status).toBe(401);
  });

  test("todas las consultas responden con lo del taller, nada de otro ni claves", async () => {
    const s = await setup();
    const ids = await s.t.run(async (ctx) => {
      const make = async (orgId: typeof s.orgId, tag: string) => {
        const now = Date.now();
        const stamp = { createdAt: now, updatedAt: now };
        const clientId = await ctx.db.insert("clients", { orgId, name: `Cliente ${tag}`, roles: ["Cliente", "Proveedor", "Trabajador"], baseSalary: 500 });
        const vehicleId = await ctx.db.insert("vehicles", { orgId, clientId, plate: `AAA-${tag}`, make: tag, model: "M", pin: "9999" });
        const categoryId = await ctx.db.insert("categories", { orgId, name: "c" });
        const productId = await ctx.db.insert("inventory", { orgId, name: `Filtro ${tag}`, code: "P1", categoryId, quantity: 3, salePrice: 10, status: "Activo", ...stamp });
        await ctx.db.insert("inventory_movements", { orgId, inventoryId: productId, delta: 3, quantityAfter: 3, source: "alta", note: `Alta ${tag}`, createdAt: now });
        await ctx.db.insert("appointments", { orgId, date: "2999-01-01", clientName: `Cliente ${tag}`, reason: "Revisión", status: "pendiente" });
        const purchaseId = await ctx.db.insert("purchases", {
          orgId, supplierId: clientId, supplierName: `Proveedor ${tag}`, status: "Recibida", paymentStatus: "Pendiente", issueDate: now, taxRate: 15,
          items: [{ id: "a", description: `Compra ${tag}`, quantity: 1, unitCost: 20, total: 20 }], ...stamp,
        });
        await ctx.db.insert("finance_transactions", { orgId, kind: "Egreso", flow: "Salida", method: "Efectivo", amount: 7, description: `Gasto ${tag}`, source: "Gastos", sourceModule: "gastos", expenseCategory: "Otros", confirmedAt: now, status: "Confirmada", ...stamp });
        await ctx.db.insert("services", { orgId, name: `Alineación ${tag}`, billingType: "unit", salePrice: 30, costPrice: 10, status: "Activo", ...stamp });
        const cuentaId = await ctx.db.insert("billing_config", { orgId, nombre: tag, ruc: "1", activa: true, ambiente: "PRODUCCION", establecimiento: "001", puntoEmision: "001", token: "SECRETO", updatedAt: now });
        await ctx.db.insert("countelseg_invoices", { orgId, sourceType: "venta", sourceId: "x", cuentaId, cuentaNombre: `Cuenta ${tag}`, ambiente: "PRODUCCION", referencia: "r", estado: "AUTORIZADO", payload: "SECRETO", totalEstimado: 10, consultas: 0, createdAt: now });
        const runId = await ctx.db.insert("payroll_runs", { orgId, periodYear: 2026, periodMonth: 12, name: "n", status: "Pagado", totalSalary: 500, totalIncome: 0, totalManualDeductions: 0, totalAdvances: 0, totalNet: 500, ...stamp });
        await ctx.db.insert("payroll_payments", { orgId, runId, workerId: clientId, workerName: `Cliente ${tag}`, salaryAmount: 500, incomeAmount: 0, manualDeductionAmount: 0, advanceAmount: 0, netAmount: 500, status: "Pagado", ...stamp });
        await ctx.db.insert("sales", { orgId, clientId, clientName: `Cliente ${tag}`, status: "Completada", completedAt: now, items: [{ id: "a", type: "part", description: `Filtro ${tag}`, quantity: 2, unitPrice: 10, total: 20 }], ...stamp });
        await ctx.db.insert("activity_events", { orgId, area: "ventas", at: now, text: `Venta ${tag}` });
        await ctx.db.insert("organization_settings", { orgId, commercialName: `Empresa ${tag}`, taxRate: 15, zeroTaxRate: 0, roundingMode: "none", currency: "USD", enabledPaymentMethods: ["Efectivo"], profitPlans: [], datilApiKey: "SECRETO", ...stamp });
        return { productId, purchaseId, vehicleId };
      };
      const mine = await make(s.orgId, "Propio");
      const theirs = await make(s.otherOrgId, "Ajeno");
      return { mine, theirs };
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await call(s.t, accessToken, name, args);
      return { error: result.isError === true, text: result.content[0].text as string };
    };

    for (const [name, args, expected] of [
      ["mi_taller", {}, "Empresa Propio"],
      ["ver_citas", {}, "Cliente Propio"],
      ["listar_personas", {}, "Cliente Propio"],
      ["listar_vehiculos", {}, "AAA-Propio"],
      ["ver_compras", {}, "Proveedor Propio"],
      ["ver_compras", { id: ids.mine.purchaseId }, "Compra Propio"],
      ["ver_almacen", { id: ids.mine.productId }, "Alta Propio"],
      ["ver_movimientos", {}, "Gasto Propio"],
      ["ver_servicios", {}, "Alineación Propio"],
      ["ver_facturas", {}, "Cuenta Propio"],
      ["ver_nomina", {}, "Cliente Propio"],
      ["analizar_periodo", {}, "Filtro Propio"],
      ["ver_actividad", {}, "Venta Propio"],
      ["listar_ordenes", { estado: "cotizacion" }, '"total": 0'],
      ["listar_ordenes", { estado: "historicas" }, '"total": 0'],
    ] as const) {
      const { error, text } = await ask(name, args);
      expect(error, `${name}: ${text}`).toBe(false);
      expect(text, name).toContain(expected);
      for (const banned of ["Ajeno", "SECRETO", "9999"]) expect(text, name).not.toContain(banned);
    }
    expect((await ask("ver_compras", { id: ids.theirs.purchaseId })).error).toBe(true);
    expect((await ask("ver_almacen", { id: ids.theirs.productId })).error).toBe(true);
  });

  test("la guía de Ajustes cubre exactamente las herramientas publicadas", async () => {
    const s = await setup();
    const response = await s.t.fetch("/mcp", {
      method: "POST",
      headers: { Authorization: `Bearer ${await connect(s)}`, "Content-Type": "application/json", "MCP-Protocol-Version": "2025-06-18" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const names = ((await response.json()).result.tools as { name: string }[]).map((t) => t.name);
    expect(MCP_GUIDE.flatMap((g) => g.tools.map((t) => t.name)).sort()).toEqual(names.sort());
  });

  test("crea y completa datos en el taller conectado, sin duplicar ni tocar otro", async () => {
    const s = await setup();
    const theirs = await s.t.run(async (ctx) => {
      const clientId = await ctx.db.insert("clients", { orgId: s.otherOrgId, name: "Ajeno" });
      const vehicleId = await ctx.db.insert("vehicles", { orgId: s.otherOrgId, clientId, plate: "XYZ-0001", make: "Kia", model: "Rio" });
      return { clientId, vehicleId };
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown>) => {
      const result = await call(s.t, accessToken, name, args);
      const raw = result.content[0].text as string;
      return { error: result.isError === true, raw, data: result.isError ? null : JSON.parse(raw) };
    };
    const rows = <T extends "clients" | "vehicles" | "work_orders">(table: T) => s.t.run((ctx) => ctx.db.query(table).collect());

    const ana = await ask("crear_cliente", { nombre: "Ana Torres", telefono: "099 123 4567" });
    expect(ana.data, ana.raw).toMatchObject({ hecho: true, nombre: "Ana Torres" });
    // El reintento devuelve lo mismo; uno parecido avisa y no se crea
    expect((await ask("crear_cliente", { nombre: "Ana Torres", telefono: "099 123 4567" })).data.id).toBe(ana.data.id);
    expect((await ask("crear_cliente", { nombre: "ana torres" })).data).toMatchObject({ hecho: false });
    expect((await rows("clients")).filter((c) => c.orgId === s.orgId)).toHaveLength(1);

    const car = await ask("crear_vehiculo", { cliente_id: ana.data.id, placa: "pcl-1791", marca: "Chevrolet", modelo: "Aveo", anio: 2015 });
    expect(car.data, car.raw).toMatchObject({ hecho: true, placa: "PCL-1791" });
    expect((await ask("crear_vehiculo", { cliente_id: ana.data.id, placa: "PCL1791", marca: "Kia", modelo: "Rio" })).raw).toContain("ya está registrada");

    const updated = await ask("actualizar_datos", { persona_id: ana.data.id, correo: "ana@example.com" });
    expect(updated.data, updated.raw).toMatchObject({ antes: { email: null }, ahora: { email: "ana@example.com" } });
    expect((await rows("clients")).find((c) => c._id === ana.data.id)).toMatchObject({ name: "Ana Torres", phone: "099 123 4567", email: "ana@example.com" });
    const km = await ask("actualizar_datos", { vehiculo_id: car.data.id, kilometraje: 50000, color: "Rojo" });
    expect(km.error, km.raw).toBe(false);
    expect((await rows("vehicles")).find((v) => v._id === car.data.id)).toMatchObject({ plate: "PCL-1791", model: "Aveo", year: 2015, color: "Rojo", mileage: 50000 });

    const cita = await ask("agendar_cita", { vehiculo_id: car.data.id, fecha: "2099-01-05", hora: "10:00", motivo: "Revisión" });
    expect(cita.data, cita.raw).toMatchObject({ hecho: true, cliente: "Ana Torres" });
    expect((await ask("agendar_cita", { nombre: "Luis", fecha: "2020-01-05", motivo: "Tarde" })).error).toBe(true);

    const order = await ask("crear_orden", { vehiculo_id: car.data.id, motivos: ["Ruido al frenar", "Cambio de aceite"] });
    expect(order.data, order.raw).toMatchObject({ hecho: true, orden: "ORD-0001", estado: "Recepción" });
    expect((await ask("crear_orden", { vehiculo_id: car.data.id, motivos: ["Otra"] })).data).toMatchObject({ hecho: false });
    const quote = await ask("crear_cotizacion", { cliente_id: ana.data.id, motivos: ["Pastillas"] });
    expect(quote.data, quote.raw).toMatchObject({ hecho: true, orden: "COT-0002" });
    expect((await rows("work_orders")).map((o) => o.symptoms)).toEqual(["Ruido al frenar\nCambio de aceite", "Pastillas"]);
    const events = await s.t.run((ctx) => ctx.db.query("work_order_events").collect());
    expect(events[0]).toMatchObject({ userId: s.ownerId, text: "Orden creada con Claude" });

    for (const [name, args] of [
      ["crear_vehiculo", { cliente_id: theirs.clientId, placa: "ABC-1234", marca: "a", modelo: "b" }],
      ["actualizar_datos", { persona_id: theirs.clientId, nombre: "Otro" }],
      ["actualizar_datos", { vehiculo_id: theirs.vehicleId, color: "Azul" }],
      ["agendar_cita", { cliente_id: theirs.clientId, fecha: "2099-01-05", motivo: "x" }],
      ["crear_orden", { vehiculo_id: theirs.vehicleId, motivos: ["x"] }],
      ["crear_cotizacion", { cliente_id: theirs.clientId, motivos: ["x"] }],
    ] as const) {
      expect((await ask(name, args)).raw, name).toContain("no existe en este taller");
    }

    // Solo queda anotado lo que sí se hizo
    const log = await s.t.run((ctx) => ctx.db.query("mcpLog").collect());
    expect(log.map((entry) => entry.tool)).toEqual(["crear_cliente", "crear_vehiculo", "actualizar_datos", "actualizar_datos", "agendar_cita", "crear_orden", "crear_cotizacion"]);
  });

  test("una conexión autorizada solo para consultar no puede escribir", async () => {
    const s = await setup();
    const c = await startConnection(s.t, "taller:leer");
    await s.owner.mutation(api.mcpAccess.chooseWorkshop, { requestId: c.requestId, orgId: s.orgId });
    const { redirectUrl } = await s.owner.action(api.mcp.authorize, { requestId: c.requestId, approve: true });
    const accessToken = await token(s.t, c, redirectUrl!);
    expect(await call(s.t, accessToken, "crear_cliente", { nombre: "No" })).toBeUndefined();
    expect(await s.t.run((ctx) => ctx.db.query("clients").collect())).toHaveLength(0);
  });

  test("agrega a la orden, asigna y cambia de estado moviendo el stock como la app", async () => {
    const s = await setup();
    const data = await s.t.run(async (ctx) => {
      const clientId = await ctx.db.insert("clients", { orgId: s.orgId, name: "Ana" });
      const workerId = await ctx.db.insert("clients", { orgId: s.orgId, name: "Carlos", roles: ["Trabajador"] });
      const vehicleId = await ctx.db.insert("vehicles", { orgId: s.orgId, clientId, plate: "PCL-1791", make: "Kia", model: "Rio" });
      await ctx.db.insert("work_orders", { orgId: s.orgId, clientId, vehicleId, number: 1, status: "Pendiente", symptoms: "Ruido", taxRate: 15, createdAt: Date.now(), updatedAt: Date.now() });
      const product = async (orgId: typeof s.orgId) => {
        const categoryId = await ctx.db.insert("categories", { orgId, name: "c" });
        return ctx.db.insert("inventory", { orgId, name: "Pastillas", code: "P1", categoryId, quantity: 3, salePrice: 20, status: "Activo", createdAt: 0, updatedAt: 0, searchText: "pastillas" });
      };
      return { workerId, clientId, productId: await product(s.orgId), theirs: await product(s.otherOrgId) };
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown>) => {
      const result = await call(s.t, accessToken, name, args);
      const raw = result.content[0].text as string;
      return { error: result.isError === true, raw, data: result.isError ? null : JSON.parse(raw) };
    };
    const stock = () => s.t.run(async (ctx) => (await ctx.db.get(data.productId))!.quantity);
    const items = () => s.t.run(async (ctx) => (await ctx.db.query("work_orders").collect())[0].items ?? []);

    // En Recepción no toca el almacén; el reintento no suma otra vez
    const line = { orden: "ORD-0001", lineas: [{ producto_id: data.productId, cantidad: 2 }, { descripcion: "Cambio", cantidad: 1, precio: 10 }] };
    const added = await ask("agregar_a_orden", line);
    expect(added.data, added.raw).toMatchObject({ hecho: true, total: 57.5, descontoStock: false });
    await ask("agregar_a_orden", line);
    expect((await items()).map((i) => i.quantity)).toEqual([2, 1]);
    expect(await stock()).toBe(3);

    const moved = await ask("cambiar_estado_orden", { orden: "1", estado: "en_reparacion" });
    expect(moved.data, moved.raw).toMatchObject({ estado: "En reparación", stock: "Se descontaron los repuestos." });
    expect(await stock()).toBe(1);

    // Sin stock no se guarda ninguna línea
    const short = await ask("agregar_a_orden", { orden: "ORD-0001", lineas: [{ descripcion: "Otra", cantidad: 1, precio: 5 }, { producto_id: data.productId, cantidad: 5 }] });
    expect(short.raw).toContain("Stock insuficiente");
    expect(await items()).toHaveLength(2);
    expect(await stock()).toBe(1);

    const assigned = await ask("asignar_orden", { orden: "ORD-0001", tecnico_id: data.workerId, entrega_estimada: "2099-01-05" });
    expect(assigned.data, assigned.raw).toMatchObject({ tecnico: "Carlos", entrega: "2099-01-05" });
    expect((await ask("asignar_orden", { orden: "ORD-0001", tecnico_id: data.clientId })).raw).toContain("no es un trabajador");

    expect((await ask("cambiar_estado_orden", { orden: "ORD-0001", estado: "completada" })).raw).toContain("saldo pendiente");
    await ask("cambiar_estado_orden", { orden: "ORD-0001", estado: "recepcion" });
    expect(await stock()).toBe(3);

    expect((await ask("agregar_a_orden", { orden: "ORD-0001", lineas: [{ producto_id: data.theirs, cantidad: 1 }] })).raw).toContain("no existe en este taller");
    expect((await ask("cambiar_estado_orden", { orden: "ORD-0099", estado: "terminado" })).error).toBe(true);
    const events = await s.t.run((ctx) => ctx.db.query("work_order_events").collect());
    expect(events.every((e) => e.userId === s.ownerId)).toBe(true);
  });

  test("corrige líneas, anota, convierte la cotización y edita citas", async () => {
    const s = await setup();
    const data = await s.t.run(async (ctx) => {
      const clientId = await ctx.db.insert("clients", { orgId: s.orgId, name: "Ana" });
      const vehicleId = await ctx.db.insert("vehicles", { orgId: s.orgId, clientId, plate: "PCL-1791", make: "Kia", model: "Rio" });
      const categoryId = await ctx.db.insert("categories", { orgId: s.orgId, name: "c" });
      const productId = await ctx.db.insert("inventory", { orgId: s.orgId, name: "Filtro", code: "F1", categoryId, quantity: 4, salePrice: 8, status: "Activo", createdAt: 0, updatedAt: 0 });
      await ctx.db.insert("work_orders", { orgId: s.orgId, clientId, vehicleId, number: 1, kind: "cotizacion", status: "Pendiente", symptoms: "Ruido", taxRate: 15, createdAt: Date.now(), updatedAt: Date.now() });
      const appointmentId = await ctx.db.insert("appointments", { orgId: s.orgId, date: "2099-01-05", clientName: "Ana", clientId, reason: "Revisión", status: "pendiente", createdBy: s.ownerId });
      const other = await ctx.db.insert("appointments", { orgId: s.otherOrgId, date: "2099-01-05", clientName: "Ajeno", reason: "x", status: "pendiente", createdBy: s.ownerId });
      return { productId, appointmentId, other };
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown>) => {
      const result = await call(s.t, accessToken, name, args);
      const raw = result.content[0].text as string;
      return { error: result.isError === true, raw, data: result.isError ? null : JSON.parse(raw) };
    };
    const order = () => s.t.run(async (ctx) => (await ctx.db.query("work_orders").collect())[0]);
    const stock = () => s.t.run(async (ctx) => (await ctx.db.get(data.productId))!.quantity);

    const converted = await ask("convertir_cotizacion", { orden: "COT-0001" });
    expect(converted.data, converted.raw).toMatchObject({ orden: "ORD-0001", antes: "COT-0001" });
    expect((await ask("convertir_cotizacion", { orden: "ORD-0001" })).error).toBe(true);

    await ask("agregar_a_orden", { orden: "1", lineas: [{ producto_id: data.productId, cantidad: 3 }] });
    await ask("cambiar_estado_orden", { orden: "1", estado: "en_reparacion" });
    expect(await stock()).toBe(1);
    const linea = (await ask("ver_orden", { numero: "ORD-0001" })).data.items[0].linea_id as string;
    const less = await ask("corregir_linea", { orden: "1", linea_id: linea, cantidad: 1, precio: 10 });
    expect(less.data, less.raw).toMatchObject({ hecho: true, total: 11.5 });
    expect(await stock()).toBe(3);
    await ask("corregir_linea", { orden: "1", linea_id: linea, quitar: true });
    expect(await stock()).toBe(4);
    expect((await order()).items).toEqual([]);
    expect((await ask("corregir_linea", { orden: "1", linea_id: linea, quitar: true })).data).toMatchObject({ hecho: false });

    const note = { orden: "1", motivos_nuevos: ["Aceite", "ruido"], hechos: [1], inspeccion: "Rayón", kilometraje: 50000 };
    const noted = await ask("anotar_orden", note);
    expect(noted.data, noted.raw).toMatchObject({ listaMotivos: [{ n: 1, motivo: "Ruido", hecho: true }, { n: 2, motivo: "Aceite" }] });
    await ask("anotar_orden", note);
    expect(await order()).toMatchObject({ symptoms: "Ruido\nAceite", symptomsChecked: [0], inspection: "Rayón", mileage: 50000 });
    expect((await ask("anotar_orden", { orden: "1", hechos: [9] })).error).toBe(true);

    const id = (await ask("ver_citas", {})).data.lista[0].id as string;
    expect(id).toBe(data.appointmentId);
    const moved = await ask("editar_cita", { cita_id: id, fecha: "2099-02-01", hora: "09:00" });
    expect(moved.data, moved.raw).toMatchObject({ fecha: "2099-02-01", hora: "09:00", motivo: "Revisión", cliente: "Ana" });
    expect((await ask("editar_cita", { cita_id: id, estado: "cancelada" })).data).toMatchObject({ estado: "cancelada" });
    expect((await ask("editar_cita", { cita_id: data.other, estado: "cancelada" })).raw).toContain("no existe en este taller");
  });

  test("factura solo si el propietario lo activa, tras revisarla, y una sola vez", async () => {
    const s = await setup();
    const data = await s.t.run(async (ctx) => {
      const clientId = await ctx.db.insert("clients", { orgId: s.orgId, name: "Ana", documentId: "1600123456" });
      const anonymous = await ctx.db.insert("clients", { orgId: s.orgId, name: "Sin cédula" });
      await ctx.db.insert("billing_config", { orgId: s.orgId, nombre: "Matriz", ruc: "1600123456001", ambiente: "PRODUCCION", establecimiento: "001", puntoEmision: "001", activa: true, token: "secreto", updatedAt: 0 });
      const order = (number: number, client: typeof clientId, status: "Completada" | "Listo", price = 20, method: "Efectivo" | "Transferencia" = "Efectivo") =>
        ctx.db.insert("work_orders", {
          orgId: s.orgId, clientId: client, number, status, symptoms: "x", taxRate: 15,
          items: [{ id: "a", type: "labor", description: "Frenos", quantity: 1, unitPrice: price, total: price }],
          payments: [{ id: "p", amount: price * 1.15, method, date: Date.now() }],
          createdAt: Date.now(), updatedAt: Date.now(),
        });
      const orderId = await order(1, clientId, "Completada");
      await order(2, clientId, "Listo");
      await order(3, anonymous, "Completada", 60);
      await order(4, anonymous, "Completada", 20, "Transferencia");
      await order(5, anonymous, "Completada", 40);
      return { orderId };
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown>) => {
      const result = await call(s.t, accessToken, name, args);
      const raw = result.content[0].text as string;
      return { error: result.isError === true, raw, data: result.isError ? null : JSON.parse(raw) };
    };
    const invoices = () => s.t.run((ctx) => ctx.db.query("countelseg_invoices").collect());

    expect((await ask("revisar_factura", { documento: "ORD-0001" })).raw).toContain("apagado");
    await expect(s.member.mutation(api.mcpAccess.setInvoicing, { orgId: s.orgId, enabled: true })).rejects.toThrow("propietario");
    await s.owner.mutation(api.mcpAccess.setInvoicing, { orgId: s.orgId, enabled: true });

    expect((await ask("revisar_factura", { documento: "ORD-0002" })).raw).toContain("Completa la orden");
    // Consumidor final: solo en efectivo y hasta $50
    expect((await ask("revisar_factura", { documento: "ORD-0003" })).raw).toContain("superiores a $50");
    expect((await ask("revisar_factura", { documento: "ORD-0004" })).raw).toContain("solo se factura en efectivo");
    const small = await ask("revisar_factura", { documento: "ORD-0005" });
    expect(small.data, small.raw).toMatchObject({ hecho: true, totalConIva: 46, comprador: { identificacion: "9999999999999" } });
    expect((await ask("enviar_factura", { revision: "inventada" })).raw).toContain("revisión no existe");

    const first = await ask("revisar_factura", { documento: "ORD-0001" });
    expect(first.data, first.raw).toMatchObject({ hecho: true, totalConIva: 23, ambiente: "PRODUCCION", comprador: { nombre: "Ana" } });
    expect(first.raw).not.toContain("secreto");
    expect(await invoices()).toHaveLength(0);

    // Si algo cambia después de revisar, no se envía
    await s.t.run((ctx) => ctx.db.patch(data.orderId, { items: [{ id: "a", type: "labor", description: "Otra cosa", quantity: 1, unitPrice: 20, total: 20 }] }));
    expect((await ask("enviar_factura", { revision: first.data.revision })).data).toMatchObject({ hecho: false });
    expect(await invoices()).toHaveLength(0);

    const second = await ask("revisar_factura", { documento: "ORD-0001" });
    vi.useFakeTimers();
    const sent = await ask("enviar_factura", { revision: second.data.revision });
    vi.useRealTimers();
    expect(sent.data, sent.raw).toMatchObject({ hecho: true, total: 23, orden: "ORD-0001" });
    expect(await invoices()).toHaveLength(1);
    expect((await ask("enviar_factura", { revision: second.data.revision })).error).toBe(true);
    expect((await ask("revisar_factura", { documento: "ORD-0001" })).data).toMatchObject({ hecho: false });
    expect(await invoices()).toHaveLength(1);
  });

  test("crea y edita productos y servicios, y ajusta existencias dejando constancia", async () => {
    const s = await setup();
    const theirs = await s.t.run(async (ctx) => {
      const categoryId = await ctx.db.insert("categories", { orgId: s.otherOrgId, name: "Filtros" });
      return ctx.db.insert("inventory", { orgId: s.otherOrgId, name: "Ajeno", code: "A1", categoryId, quantity: 9, salePrice: 1, status: "Activo", createdAt: 0, updatedAt: 0 });
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown>) => {
      const result = await call(s.t, accessToken, name, args);
      const raw = result.content[0].text as string;
      return { error: result.isError === true, raw, data: result.isError ? null : JSON.parse(raw) };
    };

    // La categoría de otro taller no cuenta: hay que crearla aquí
    const product = { nombre: "Filtro de aceite", precio_venta: 8, costo: 5, categoria: "Filtros", cantidad: 4, ubicacion: "A1" };
    expect((await ask("crear_producto", product)).data).toMatchObject({ hecho: false, categorias: [] });
    const made = await ask("crear_producto", { ...product, crear_categoria: true });
    expect(made.data, made.raw).toMatchObject({ hecho: true, existencias: 4 });
    expect((await ask("crear_producto", { ...product, precio_venta: 9 })).data).toMatchObject({ hecho: false });
    const id = made.data.id as string;
    const row = () => s.t.run(async (ctx) => (await ctx.db.query("inventory").collect()).find((i) => i._id === id)!);

    const edited = await ask("editar_producto", { producto_id: id, precio_venta: 9.5, minimo: 2 });
    expect(edited.data, edited.raw).toMatchObject({ antes: { salePrice: 8, minQuantity: null }, ahora: { salePrice: 9.5, minQuantity: 2 } });
    expect(await row()).toMatchObject({ name: "Filtro de aceite", salePrice: 9.5, costPrice: 5, location: "A1", quantity: 4 });

    const count = { motivo: "Conteo", productos: [{ producto_id: id, cantidad_actual: 4, cantidad_nueva: 7 }] };
    const adjusted = await ask("ajustar_stock", count);
    expect(adjusted.data, adjusted.raw).toMatchObject({ orden: "AJ-0001", cambios: [{ antes: 4, ahora: 7 }] });
    expect((await ask("ajustar_stock", count)).data).toMatchObject({ hecho: false });
    expect((await ask("ajustar_stock", { motivo: "Otro", productos: [{ producto_id: id, cantidad_actual: 4, cantidad_nueva: 1 }] })).raw).toContain("cambió");
    expect((await row()).quantity).toBe(7);
    const [adjustment] = await s.t.run((ctx) => ctx.db.query("inventory_adjustments").collect());
    expect(adjustment).toMatchObject({ userId: s.ownerId, reason: "Conteo", note: "Hecho con Claude" });

    const service = await ask("crear_servicio", { nombre: "Alineación", precio_venta: 15 });
    expect(service.data, service.raw).toMatchObject({ hecho: true });
    expect((await ask("editar_servicio", { servicio_id: service.data.id, precio_venta: 18 })).data).toMatchObject({ antes: { salePrice: 15 }, ahora: { salePrice: 18 } });

    for (const [name, args] of [
      ["editar_producto", { producto_id: theirs, precio_venta: 2 }],
      ["ajustar_stock", { motivo: "x", productos: [{ producto_id: theirs, cantidad_actual: 9, cantidad_nueva: 0 }] }],
    ] as const) {
      expect((await ask(name, args)).raw, name).toContain("no existe en este taller");
    }
  });

  test("registra una compra, la corrige y la carga al almacén sin mover dinero", async () => {
    const s = await setup();
    const data = await s.t.run(async (ctx) => {
      const categoryId = await ctx.db.insert("categories", { orgId: s.orgId, name: "Filtros" });
      const productId = await ctx.db.insert("inventory", { orgId: s.orgId, name: "Filtro", code: "F1", categoryId, quantity: 1, costPrice: 4, salePrice: 8, status: "Activo", createdAt: 0, updatedAt: 0 });
      const clientId = await ctx.db.insert("clients", { orgId: s.orgId, name: "Ana", documentId: "1600123456" });
      const theirs = await ctx.db.insert("clients", { orgId: s.otherOrgId, name: "Ajeno", roles: ["Proveedor"] });
      return { productId, clientId, theirs };
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown>) => {
      const result = await call(s.t, accessToken, name, args);
      const raw = result.content[0].text as string;
      return { error: result.isError === true, raw, data: result.isError ? null : JSON.parse(raw) };
    };
    const stock = () => s.t.run(async (ctx) => (await ctx.db.query("inventory").collect()).map((i) => [i.name, i.quantity, i.costPrice]));

    const supplier = await ask("crear_proveedor", { nombre: "Repuestos Andinos", ruc: "1790012345001" });
    expect(supplier.data, supplier.raw).toMatchObject({ hecho: true });
    // Quien ya existe no se duplica
    expect((await ask("crear_proveedor", { nombre: "Ana", ruc: "1600123456" })).data.id).toBe(data.clientId);

    const bill = {
      proveedor_id: supplier.data.id, fecha: "2026-12-29", numero: "001-001-000000123",
      lineas: [{ producto_id: data.productId, cantidad: 4, costo_unitario: 5 }, { descripcion: "Bujía", cantidad: 2, costo_unitario: 3 }, { descripcion: "Flete", cantidad: 1, costo_unitario: 2 }],
    };
    expect((await ask("registrar_compra", { ...bill, total_documento: 99 })).data).toMatchObject({ hecho: false });
    const made = await ask("registrar_compra", { ...bill, total_documento: 32.2 });
    expect(made.data, made.raw).toMatchObject({ hecho: true, estado: "Borrador", total: 32.2 });
    expect((await ask("registrar_compra", { ...bill, total_documento: 32.2 })).data.id).toBe(made.data.id);
    expect((await ask("registrar_compra", { ...bill, lineas: bill.lineas.slice(0, 1) })).raw).toContain("Ya existe un documento");

    const edited = await ask("editar_compra", { compra_id: made.data.id, lineas: [{ producto_id: data.productId, cantidad: 6, costo_unitario: 5 }, ...bill.lineas.slice(1)] });
    expect(edited.data, edited.raw).toMatchObject({ total: 43.7 });
    expect(await stock()).toEqual([["Filtro", 1, 4]]);

    // Las líneas sin producto se deciden antes de cargar
    const pending = await ask("cargar_compra", { compra_id: made.data.id });
    expect(pending.data, pending.raw).toMatchObject({ hecho: false, lineas: [{ descripcion: "Bujía" }, { descripcion: "Flete" }] });
    const [spark, freight] = pending.data.lineas as { linea_id: string }[];
    const loaded = await ask("cargar_compra", { compra_id: made.data.id, productos_nuevos: [{ linea_id: spark.linea_id, nombre: "Bujía", precio_venta: 6 }], sin_inventario: [freight.linea_id] });
    expect(loaded.data, loaded.raw).toMatchObject({ hecho: true, estado: "Recibida" });
    expect(await stock()).toEqual([["Filtro", 7, 5], ["Bujía", 2, 3]]);
    expect((await ask("cargar_compra", { compra_id: made.data.id })).data).toMatchObject({ hecho: false });
    expect((await ask("editar_compra", { compra_id: made.data.id, numero: "1" })).error).toBe(true);
    expect(await s.t.run((ctx) => ctx.db.query("finance_transactions").collect())).toHaveLength(0);
    const events = await s.t.run((ctx) => ctx.db.query("activity_events").collect());
    expect(events.length > 0 && events.every((e) => e.userId === s.ownerId)).toBe(true);
    expect((await ask("registrar_compra", { ...bill, numero: "2", proveedor_id: data.theirs })).raw).toContain("no existe en este taller");
  });

  test("registra cobros y gastos solo si se activa, tras revisarlos, y una sola vez", async () => {
    const s = await setup();
    const ids = await s.t.run(async (ctx) => {
      const clientId = await ctx.db.insert("clients", { orgId: s.orgId, name: "Ana" });
      const orderId = await ctx.db.insert("work_orders", {
        orgId: s.orgId, clientId, number: 1, status: "Listo", symptoms: "x", taxRate: 15,
        items: [{ id: "a", type: "labor", description: "Frenos", quantity: 1, unitPrice: 100, total: 100 }],
        createdAt: Date.now(), updatedAt: Date.now(),
      });
      const bankId = await ctx.db.insert("banks", { orgId: s.orgId, name: "Pichincha", currentBalance: 200, status: "Activo", createdAt: 0, updatedAt: 0 });
      return { orderId, bankId };
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown>) => {
      const result = await call(s.t, accessToken, name, args);
      const raw = result.content[0].text as string;
      return { error: result.isError === true, raw, data: result.isError ? null : JSON.parse(raw) };
    };
    const movements = () => s.t.run((ctx) => ctx.db.query("finance_transactions").collect());

    expect((await ask("revisar_cobro", { documento: "ORD-0001", metodo: "Efectivo" })).raw).toContain("apagado");
    await expect(s.member.mutation(api.mcpAccess.setMoney, { orgId: s.orgId, enabled: true })).rejects.toThrow("propietario");
    await s.owner.mutation(api.mcpAccess.setMoney, { orgId: s.orgId, enabled: true });

    expect((await ask("revisar_cobro", { documento: "ORD-0001", metodo: "Efectivo" })).raw).toContain("caja está cerrada");
    expect((await ask("revisar_cobro", { documento: "ORD-0001", metodo: "Transferencia", monto: 500, comprobante: "1" })).raw).toContain("supera el saldo");

    const review = await ask("revisar_cobro", { documento: "ORD-0001", metodo: "Transferencia", monto: 15, comprobante: "123" });
    expect(review.data, review.raw).toMatchObject({ hecho: true, saldo: 115, cobro: 15, saldoDespues: 100, destino: "Pichincha" });
    expect(await movements()).toHaveLength(0);
    const done = await ask("registrar_cobro", { revision: review.data.revision });
    expect(done.data, done.raw).toMatchObject({ hecho: true, saldo: 100 });
    expect((await ask("registrar_cobro", { revision: review.data.revision })).error).toBe(true);
    expect(await movements()).toHaveLength(1);
    expect((await s.t.run((ctx) => ctx.db.get(ids.bankId)))?.currentBalance).toBe(215);

    // Si el saldo cambia después de revisar, no se registra
    const stale = await ask("revisar_cobro", { documento: "ORD-0001", metodo: "Transferencia", comprobante: "4" });
    await s.t.run((ctx) => ctx.db.patch(ids.orderId, { items: [{ id: "a", type: "labor", description: "Frenos", quantity: 1, unitPrice: 200, total: 200 }] }));
    expect((await ask("registrar_cobro", { revision: stale.data.revision })).data).toMatchObject({ hecho: false });
    expect(await movements()).toHaveLength(1);

    const expense = await ask("revisar_gasto", { monto: 8, detalle: "Taxi", categoria: "Transporte", cuenta: "pichincha", comprobante: "99" });
    expect(expense.data, expense.raw).toMatchObject({ hecho: true, monto: 8, saleDe: "Pichincha" });
    const saved = await ask("registrar_gasto", { revision: expense.data.revision });
    expect(saved.data, saved.raw).toMatchObject({ hecho: true, monto: 8 });
    expect(await movements()).toHaveLength(2);
    expect((await s.t.run((ctx) => ctx.db.get(ids.bankId)))?.currentBalance).toBe(207);
    const again = await ask("revisar_gasto", { monto: 8, detalle: "Taxi", categoria: "Transporte", cuenta: "Pichincha", comprobante: "99" });
    expect(again.data.posibleRepetido).toEqual(["Taxi"]);
  });

  test("vende en mostrador, cobra, paga a proveedores, da crédito y abre y cierra caja", async () => {
    const s = await setup();
    const ids = await s.t.run(async (ctx) => {
      const categoryId = await ctx.db.insert("categories", { orgId: s.orgId, name: "Filtros" });
      const productId = await ctx.db.insert("inventory", { orgId: s.orgId, name: "Filtro", code: "F1", categoryId, quantity: 5, salePrice: 10, status: "Activo", createdAt: 0, updatedAt: 0 });
      const clientId = await ctx.db.insert("clients", { orgId: s.orgId, name: "Ana", roles: ["Cliente", "Proveedor"] });
      const orderId = await ctx.db.insert("work_orders", {
        orgId: s.orgId, clientId, number: 1, status: "Listo", symptoms: "x", taxRate: 15,
        items: [{ id: "a", type: "labor", description: "Frenos", quantity: 1, unitPrice: 100, total: 100 }],
        createdAt: Date.now(), updatedAt: Date.now(),
      });
      const purchaseId = await ctx.db.insert("purchases", {
        orgId: s.orgId, supplierId: clientId, supplierName: "Ana", number: "001-7", status: "Recibida", paymentStatus: "Pendiente", taxRate: 15,
        items: [{ id: "l", description: "Aceite", quantity: 1, unitCost: 20, total: 20 }],
        issueDate: Date.now(), createdAt: Date.now(), updatedAt: Date.now(),
      });
      return { productId, orderId, purchaseId };
    });
    const accessToken = await connect(s);
    const ask = async (name: string, args: Record<string, unknown>) => {
      const result = await call(s.t, accessToken, name, args);
      const raw = result.content[0].text as string;
      return { error: result.isError === true, raw, data: result.isError ? null : JSON.parse(raw) };
    };
    const stock = async () => (await s.t.run((ctx) => ctx.db.get(ids.productId)))?.quantity;

    // Vender mueve stock pero no dinero: no pide el permiso
    const sale = await ask("crear_venta", { lineas: [{ producto_id: ids.productId, cantidad: 2 }] });
    expect(sale.data, sale.raw).toMatchObject({ hecho: true, orden: "VTA-0001", total: 23, cliente: "Consumidor Final" });
    expect(await stock()).toBe(3);
    expect((await ask("crear_venta", { lineas: [{ producto_id: ids.productId, cantidad: 9 }] })).error).toBe(true);
    expect(await s.t.run((ctx) => ctx.db.query("sales").collect())).toHaveLength(1);

    expect((await ask("abrir_caja", { monto_inicial: 50 })).raw).toContain("apagado");
    expect((await ask("cambiar_estado_orden", { orden: "ORD-0001", estado: "completada", credito_vence: "2099-01-01" })).raw).toContain("apagado");
    await s.owner.mutation(api.mcpAccess.setMoney, { orgId: s.orgId, enabled: true });
    expect((await ask("abrir_caja", { monto_inicial: 50 })).data).toMatchObject({ hecho: true });

    const charge = await ask("revisar_cobro", { documento: "VTA-0001", metodo: "Efectivo" });
    expect(charge.data, charge.raw).toMatchObject({ hecho: true, cobro: 23, alRegistrar: "La venta quedará completada." });
    const charged = await ask("registrar_cobro", { revision: charge.data.revision });
    expect(charged.data, charged.raw).toMatchObject({ hecho: true, saldo: 0, venta: "Completada" });

    const pay = await ask("revisar_pago", { compra: "001-7", metodo: "Efectivo", monto: 10 });
    expect(pay.data, pay.raw).toMatchObject({ hecho: true, saldo: 23, pago: 10, saldoDespues: 13 });
    const paid = await ask("registrar_pago", { revision: pay.data.revision });
    expect(paid.data, paid.raw).toMatchObject({ hecho: true, saldo: 13 });
    expect((await s.t.run((ctx) => ctx.db.get(ids.purchaseId)))?.paymentStatus).toBe("Parcial");

    const credit = await ask("cambiar_estado_orden", { orden: "ORD-0001", estado: "completada", credito_vence: "2099-01-01" });
    expect(credit.data, credit.raw).toMatchObject({ hecho: true, estado: "Completada" });
    expect((await s.t.run((ctx) => ctx.db.get(ids.orderId)))?.credit).toBeDefined();

    // 50 + 23 - 10 = 63
    const closing = await ask("revisar_cierre", { contado: 60 });
    expect(closing.data, closing.raw).toMatchObject({ hecho: true, esperado: 63, contado: 60 });
    expect(closing.data.diferencia).toContain("Faltante");
    const closed = await ask("cerrar_caja", { revision: closing.data.revision });
    expect(closed.data, closed.raw).toMatchObject({ hecho: true, contado: 60 });
    expect(await s.t.run((ctx) => ctx.db.query("cash_sessions").withIndex("by_org_and_status", (q) => q.eq("orgId", s.orgId).eq("status", "open")).first())).toBeNull();
  });
});
