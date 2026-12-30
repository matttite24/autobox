"use client";

import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { MCP_GUIDE, MCP_UPDATED, MCP_VERSION } from "@convex/lib/mcpGuide";
import { useOrg } from "@/components/providers/org-provider";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { ClaudeLogo } from "@/components/auth/claude-logo";
import { ChevronDownIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";
import { formatDayTime } from "@/lib/format-day";

/** La dirección que se pega en Claude: las acciones HTTP de Convex viven en `.convex.site`. */
const MCP_URL = `${(process.env.NEXT_PUBLIC_CONVEX_URL ?? "").replace(".convex.cloud", ".convex.site")}/mcp`;

const TOOLS = new Map(MCP_GUIDE.flatMap((g) => g.tools.map((t) => [t.name, t.log] as const)));

export function ClaudeSettingsSection({ visible }: { visible: boolean }) {
  return visible ? <Claude /> : null;
}

function Claude() {
  const { orgId, role } = useOrg();
  const owner = role === "owner";
  const allowed = owner || role === "admin";
  const connections = useQuery(api.mcp.listConnections, allowed ? {} : "skip");
  const clients = useQuery(api.mcpAccess.workshopClients, orgId && allowed ? { orgId } : "skip");
  const activity = useQuery(api.mcpLog.recent, orgId && allowed ? { orgId } : "skip");
  const revoke = useMutation(api.mcp.revokeConnection);
  const invoicing = useQuery(api.mcpAccess.invoicing, orgId && allowed ? { orgId } : "skip");
  const setInvoicing = useMutation(api.mcpAccess.setInvoicing);
  const moneyAllowed = useQuery(api.mcpAccess.moneyAllowed, orgId && allowed ? { orgId } : "skip");
  const setMoney = useMutation(api.mcpAccess.setMoney);

  if (role && !allowed) {
    return <p className="mx-auto w-full max-w-3xl py-10 text-center text-sm text-muted-foreground">Solo el propietario o un administrador puede conectar el asistente.</p>;
  }

  const mine = connections && clients ? connections.filter((c) => c.clientId && clients.includes(c.clientId)) : undefined;

  // Activa = hay al menos una conexión autorizada para este taller
  const active = mine === undefined ? undefined : mine.length > 0;
  const lastUse = Math.max(0, ...(mine ?? []).map((c) => c.lastUsedAt ?? 0));

  const copy = async () => {
    await navigator.clipboard.writeText(MCP_URL);
    toastManager.add({ type: "success", title: "Dirección copiada" });
  };

  const disconnect = async (id: string) => {
    try {
      await revoke({ id });
      toastManager.add({ type: "success", title: "Conexión desconectada" });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo desconectar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const toggleInvoicing = async (enabled: boolean) => {
    if (!orgId) return;
    try {
      await setInvoicing({ orgId, enabled });
      toastManager.add({ type: "success", title: enabled ? "Claude ya puede facturar" : "Claude ya no puede facturar" });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo cambiar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const toggleMoney = async (enabled: boolean) => {
    if (!orgId) return;
    try {
      await setMoney({ orgId, enabled });
      toastManager.add({ type: "success", title: enabled ? "Claude ya puede registrar dinero" : "Claude ya no puede registrar dinero" });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo cambiar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  return (
    <section className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Claude</h2>
        <p className="text-sm text-muted-foreground">Consulta y maneja este taller desde Claude. No anula ni borra, y el dinero y las facturas solo si lo permites.</p>
      </div>

      <div className="flex items-center gap-3 rounded-xl border bg-card p-4" role="status">
        <ClaudeLogo className="size-8 shrink-0" />
        {active === undefined ? (
          <Skeleton className="h-10 flex-1" />
        ) : (
          <>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Integración con Claude (MCP)</p>
              <p className="text-xs text-muted-foreground">
                {!active ? "Este taller no está conectado." : lastUse ? `Último uso ${formatDayTime(lastUse)}` : "Conectada, todavía sin actividad."}
              </p>
            </div>
            <Badge variant={active ? "success" : "outline"} className="shrink-0">{active ? "Activa" : "Inactiva"}</Badge>
          </>
        )}
      </div>

      {!owner && <p className="text-xs text-muted-foreground">Solo el propietario puede cambiar los dos permisos siguientes.</p>}

      <label className="flex items-center gap-3 rounded-xl border bg-card p-4">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Permitir facturar</span>
          <span className="block text-xs text-muted-foreground">
            Claude muestra la factura y la envía al SRI cuando la confirmas. Una factura enviada no se puede borrar.
          </span>
        </span>
        <Switch checked={invoicing ?? false} disabled={!owner || invoicing === undefined} onCheckedChange={toggleInvoicing} />
      </label>

      <label className="flex items-center gap-3 rounded-xl border bg-card p-4">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Permitir registrar dinero</span>
          <span className="block text-xs text-muted-foreground">
            Cobros, pagos, gastos, crédito y caja. Claude pide confirmación antes de anotar; no mueve dinero real.
          </span>
        </span>
        <Switch checked={moneyAllowed ?? false} disabled={!owner || moneyAllowed === undefined} onCheckedChange={toggleMoney} />
      </label>

      <div className="space-y-2 rounded-xl border bg-card p-4">
        <p className="text-sm">En claude.ai: Personalizar → Conectores → añadir conector personalizado, con esta dirección.</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded-lg bg-muted px-3 py-2 text-xs">{MCP_URL}</code>
          <Button type="button" size="sm" variant="outline" onClick={copy}>Copiar</Button>
        </div>
      </div>

      <div className="space-y-4">
        {(["Consultar", "Hacer"] as const).map((section) => (
          <div key={section} className="space-y-2">
            <h3 className="text-sm font-semibold">{section === "Consultar" ? "Qué puedes preguntarle" : "Qué puede hacer por ti"}</h3>
            <div className="divide-y rounded-xl border bg-card">
              {MCP_GUIDE.filter((g) => g.section === section).map((group) => {
                const off = group.needs === "money" ? moneyAllowed === false : group.needs === "invoicing" ? invoicing === false : false;
                return (
                  <details key={group.group} className="group px-4">
                    <summary className="flex cursor-pointer items-center gap-2 py-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="min-w-0 flex-1">{group.group}</span>
                      {off && <Badge variant="outline" className="shrink-0">Apagado</Badge>}
                      <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{group.tools.length}</span>
                      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" aria-hidden="true" />
                    </summary>
                    <ul className="space-y-3 pb-3">
                      {group.tools.map((tool) => (
                        <li key={tool.name}>
                          <p className="text-sm">{tool.can}</p>
                          <p className="text-xs text-muted-foreground">«{tool.example}»</p>
                        </li>
                      ))}
                    </ul>
                  </details>
                );
              })}
            </div>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Versión {MCP_VERSION} · {MCP_UPDATED}. Cuando haya funciones nuevas, actualiza el conector: en Claude desconéctalo,
          vuelve a conectarlo y abre un chat nuevo.
        </p>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Conexiones</h3>
        <div className="divide-y rounded-xl border bg-card">
          {mine === undefined ? (
            <Skeleton className="m-4 h-10" />
          ) : mine.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Todavía no hay conexiones.</p>
          ) : (
            mine.map((c) => (
              <div key={c.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{c.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Conectada el {formatDayTime(c.createdAt)}
                    {c.lastUsedAt ? ` · último uso ${formatDayTime(c.lastUsedAt)}` : ""}
                  </p>
                </div>
                <ConfirmDeleteButton label={`Desconectar ${c.name}`} hint="Pulsa de nuevo para desconectar" onConfirm={() => disconnect(c.id)} />
              </div>
            ))
          )}
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Actividad reciente</h3>
        <div className="divide-y rounded-xl border bg-card">
          {activity === undefined ? (
            <Skeleton className="m-4 h-10" />
          ) : activity.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Aún no ha hecho nada.</p>
          ) : (
            activity.map((row) => (
              <div key={row.id} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm">
                <span className="min-w-0 break-words">
                  {TOOLS.get(row.tool) ?? row.tool}
                  {/* Los identificadores internos no dicen nada a la persona */}
                  {row.ref && row.ref.length < 30 ? <span className="text-muted-foreground"> · {row.ref}</span> : null}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatDayTime(row.at)}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
