"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { useAction, useConvexAuth, useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { AuthShell } from "@/components/auth/auth-shell";
import { ConnectForm, ConnectHeader, connectionApp } from "@/components/auth/connect-view";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { useOrg } from "@/components/providers/org-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** Donde el propietario o un administrador autoriza a Claude a consultar un taller. Claude abre esta página al conectarse. */
function ConnectPage() {
  const requestId = useSearchParams().get("request") ?? "";
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { orgId: activeOrgId } = useOrg();
  const { signOut } = useAuthActions();
  // La solicitud se puede leer sin sesión: así la pantalla de entrada ya dice quién pide conectarse
  const request = useQuery(api.mcp.getAuthRequest, requestId ? { requestId } : "skip");
  // Directo de la consulta: `undefined` es «cargando», no «sin talleres»
  const orgs = useQuery(api.organizations.listMine, isAuthenticated ? {} : "skip");
  const user = useQuery(api.users.currentUser, isAuthenticated ? {} : "skip");
  const chooseWorkshop = useMutation(api.mcpAccess.chooseWorkshop);
  const authorize = useAction(api.mcp.authorize);
  const [chosen, setChosen] = useState<Id<"organizations"> | null>(null);
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState("");

  const managed = (orgs ?? []).filter((o) => o.role !== "member");
  const orgId = chosen ?? managed.find((o) => o._id === activeOrgId)?._id ?? managed[0]?._id ?? null;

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

  const switchAccount = async () => {
    await signOut();
    window.location.assign(`/login?conectar=${encodeURIComponent(requestId)}`);
  };

  const app = connectionApp(request);
  const loading = requestId && (isLoading || request === undefined || (isAuthenticated && orgs === undefined));

  let content: React.ReactNode;
  if (!requestId) {
    content = <p className="text-center text-sm">Este enlace está incompleto. Vuelve a conectar desde Claude.</p>;
  } else if (loading) {
    content = <Spinner className="mx-auto size-6" />;
  } else if (!request || request.status !== "pending") {
    content = <p className="text-center text-sm">Esta solicitud caducó o ya se respondió. Vuelve a conectar desde Claude.</p>;
  } else if (!isAuthenticated) {
    content = (
      <>
        <p className="text-center text-sm">Primero entra en tu cuenta de Autobox.</p>
        <Button size="lg" className="w-full" render={<Link href={`/login?conectar=${encodeURIComponent(requestId)}`} />}>
          Iniciar sesión
        </Button>
      </>
    );
  } else {
    content = (
      <ConnectForm
        app={app}
        canWrite={request.scopes.some((scope) => scope.name === "taller:escribir")}
        email={user?.email}
        workshops={managed.map((o) => ({ id: o._id, name: o.name }))}
        workshopId={orgId}
        busy={busy}
        onWorkshop={setChosen}
        onDecide={decide}
        onSwitchAccount={switchAccount}
      />
    );
  }

  return (
    <AuthShell brand={false}>
      <div className="space-y-6">
        <ConnectHeader app={app.host ? app : { host: "", isClaude: true, name: "Claude" }} />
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
