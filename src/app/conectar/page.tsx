"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAction, useConvexAuth, useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { AuthShell } from "@/components/auth/auth-shell";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { useOrg } from "@/components/providers/org-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select-field";
import { Spinner } from "@/components/ui/spinner";

/** Donde el propietario autoriza a Claude a consultar un taller. Claude abre esta página al conectarse. */
function ConnectPage() {
  const requestId = useSearchParams().get("request") ?? "";
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { orgs, orgId: activeOrgId } = useOrg();
  const request = useQuery(api.mcp.getAuthRequest, isAuthenticated && requestId ? { requestId } : "skip");
  const chooseWorkshop = useMutation(api.mcpAccess.chooseWorkshop);
  const authorize = useAction(api.mcp.authorize);
  const [chosen, setChosen] = useState<Id<"organizations"> | null>(null);
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState("");

  const owned = orgs.filter((o) => o.role === "owner");
  const orgId = chosen ?? owned.find((o) => o._id === activeOrgId)?._id ?? owned[0]?._id ?? null;

  const decide = async (approve: boolean) => {
    setBusy(approve ? "allow" : "deny");
    setError("");
    try {
      if (approve && orgId) await chooseWorkshop({ requestId, orgId });
      const { redirectUrl } = await authorize({ requestId, approve });
      if (redirectUrl) window.location.assign(redirectUrl);
    } catch (err) {
      setError(errorMessage(err, "No se pudo completar. Vuelve a empezar desde Claude."));
      setBusy(null);
    }
  };

  let content: React.ReactNode;
  if (!requestId) {
    content = <p className="text-sm">Este enlace está incompleto. Vuelve a conectar desde Claude.</p>;
  } else if (isLoading || (isAuthenticated && request === undefined)) {
    content = <Spinner className="size-6" />;
  } else if (!isAuthenticated) {
    content = (
      <>
        <p className="text-sm">Entra en tu cuenta de Autobox para autorizar la conexión.</p>
        <Button size="lg" className="w-full" render={<Link href={`/login?conectar=${encodeURIComponent(requestId)}`} />}>
          Continuar
        </Button>
      </>
    );
  } else if (!request || request.status !== "pending") {
    content = <p className="text-sm">Esta solicitud caducó o ya se respondió. Vuelve a conectar desde Claude.</p>;
  } else {
    content = (
      <>
        <div className="space-y-1">
          <p className="text-sm">
            <strong>{request.clientName ?? "Una aplicación"}</strong> (nombre sin verificar) pide consultar los datos de tu
            taller. No puede crear ni cambiar nada.
          </p>
          {request.redirectUri && (
            <p className="text-xs break-words text-muted-foreground">
              Volverás a {new URL(request.redirectUri).host}
            </p>
          )}
        </div>
        {owned.length === 0 ? (
          <p className="text-sm">Solo el propietario de un taller puede conectar el asistente.</p>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="org">Taller</Label>
            <SelectField
              id="org"
              className="w-full"
              value={orgId ?? owned[0]._id}
              options={owned.map((o) => ({ value: o._id, label: o.name }))}
              onChange={setChosen}
            />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Button variant="outline" loading={busy === "deny"} disabled={busy !== null} onClick={() => decide(false)}>
            Rechazar
          </Button>
          <Button loading={busy === "allow"} disabled={busy !== null || !orgId} onClick={() => decide(true)}>
            Autorizar
          </Button>
        </div>
      </>
    );
  }

  return (
    <AuthShell>
      <div className="space-y-6">
        <h1 className="text-xl font-semibold tracking-tight">Conectar asistente</h1>
        {error && (
          <Alert variant="error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {content}
      </div>
    </AuthShell>
  );
}

export default function ConnectPageWrapper() {
  return (
    <Suspense>
      <ConnectPage />
    </Suspense>
  );
}
