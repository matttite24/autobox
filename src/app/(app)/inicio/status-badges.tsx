"use client";

import Link from "next/link";
import { useConvexAuth } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { ClaudeLogo } from "@/components/auth/claude-logo";
import { FileTextIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";

/**
 * Estado de las integraciones del taller, con acceso a su ajuste. Cada indicador sale solo para quien
 * puede cambiarlo: Claude, el propietario; facturación, propietario y administradores.
 */
export function StatusBadges() {
  const { orgId, role, isManager } = useOrg();
  const { isAuthenticated } = useConvexAuth();
  const ready = isAuthenticated && !!orgId;
  const owner = role === "owner";

  const connections = useQuery(api.mcp.listConnections, ready && owner ? {} : "skip");
  const clients = useQuery(api.mcpAccess.workshopClients, ready && owner ? { orgId } : "skip");
  const billing = useQuery(api.countelseg.publico.cuentas, ready && isManager ? { orgId } : "skip");

  // Mismo criterio que Ajustes → Claude: hay al menos una conexión autorizada para este taller
  const claude = connections && clients ? connections.some((c) => c.clientId && clients.includes(c.clientId)) : undefined;

  const accounts = billing?.cuentas.filter((c) => c.hasToken);
  const invoicing =
    accounts === undefined
      ? undefined
      : accounts.some((c) => c.ambiente === "PRODUCCION")
        ? ({ label: "Facturación activa", variant: "success" } as const)
        : accounts.length > 0
          ? ({ label: "Facturación en pruebas", variant: "warning" } as const)
          : ({ label: "Facturación sin configurar", variant: "outline" } as const);

  if (claude === undefined && !invoicing) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {claude !== undefined && (
        <Badge size="lg" variant={claude ? "success" : "outline"} render={<Link href="/ajustes?section=claude" />}>
          <ClaudeLogo className="size-3.5" />
          {claude ? "Claude conectado" : "Claude sin conectar"}
        </Badge>
      )}
      {invoicing && (
        <Badge size="lg" variant={invoicing.variant} render={<Link href="/ajustes?section=facturacion" />}>
          <FileTextIcon className="size-3.5" />
          {invoicing.label}
        </Badge>
      )}
    </div>
  );
}
