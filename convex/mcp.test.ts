/// <reference types="vite/client" />
import mcpTest from "@convex-dev/mcp/test";
import { convexTest } from "convex-test";
import { beforeAll, describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.*s");
const SITE = "https://taller.example.convex.site";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

beforeAll(() => {
  process.env.CONVEX_SITE_URL = SITE;
  process.env.MCP_CONSENT_URL = "https://app.example.com/conectar";
});

async function setup() {
  const t = convexTest(schema, modules);
  mcpTest.register(t);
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

async function callMiTaller(t: Setup["t"], accessToken: string) {
  const response = await t.fetch("/mcp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "mi_taller", arguments: {} } }),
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
});
