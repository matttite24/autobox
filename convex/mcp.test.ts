/// <reference types="vite/client" />
import mcpTest from "@convex-dev/mcp/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { mcp } from "./mcp";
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
async function startConnection(t: Setup["t"]) {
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

    expect((await callMiTaller(s.t, accessToken)).structuredContent).toEqual({ taller: "Taller Uno", rol: "owner" });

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

  test("autorizar sin elegir taller no da acceso a ningún dato", async () => {
    const s = await setup();
    const c = await startConnection(s.t);
    const { redirectUrl } = await s.member.action(api.mcp.authorize, { requestId: c.requestId, approve: true });
    expect((await callMiTaller(s.t, await token(s.t, c, redirectUrl!))).isError).toBe(true);
  });

  test("las herramientas declaran permiso y marca de solo lectura", () => {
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
});
