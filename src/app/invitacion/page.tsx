"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { AuthShell } from "@/components/auth/auth-shell";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { useOrg } from "@/components/providers/org-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

const ROLE_LABELS = { admin: "Administrador", member: "Miembro" } as const;

/** Destino del enlace de invitación. Sin sesión, primero se crea la cuenta o se entra con el correo invitado. */
function InvitationPage() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { signOut } = useAuthActions();
  const { setOrgId } = useOrg();
  const invitation = useQuery(api.organizations.invitation, isAuthenticated && token ? { token } : "skip");
  const accept = useMutation(api.organizations.acceptInvitation);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const login = `/login?invitacion=${encodeURIComponent(token)}`;

  const join = async () => {
    setBusy(true);
    setError("");
    try {
      setOrgId(await accept({ token }));
      router.replace("/inicio");
    } catch (err) {
      setError(errorMessage(err, "No se pudo completar. Inténtalo de nuevo."));
      setBusy(false);
    }
  };

  const switchAccount = async () => {
    await signOut();
    window.location.assign(login);
  };

  let content: React.ReactNode;
  if (!token) {
    content = <p className="text-sm">Este enlace está incompleto. Pide que te lo envíen otra vez.</p>;
  } else if (isLoading || (isAuthenticated && invitation === undefined)) {
    content = <Spinner className="size-6" />;
  } else if (!isAuthenticated) {
    content = (
      <>
        <p className="text-sm">Te invitaron a un taller. Entra o crea tu cuenta con el correo al que te invitaron.</p>
        <Button size="lg" className="w-full" render={<Link href={login} />}>Continuar</Button>
      </>
    );
  } else if (!invitation) {
    content = (
      <>
        <p className="text-sm">La invitación ya se usó o caducó. Pide un enlace nuevo.</p>
        <Button variant="outline" className="w-full" render={<Link href="/inicio" />}>Ir al inicio</Button>
      </>
    );
  } else if (!invitation.emailMatches) {
    content = (
      <>
        <p className="text-sm">Esta invitación es para <strong>{invitation.email}</strong>. Entra con ese correo.</p>
        <Button className="w-full" onClick={switchAccount}>Cambiar de cuenta</Button>
      </>
    );
  } else {
    content = (
      <>
        <div>
          <p className="font-semibold">{invitation.orgName}</p>
          <p className="text-xs text-muted-foreground">
            {ROLE_LABELS[invitation.role]}
            {invitation.invitedBy ? ` · Invita ${invitation.invitedBy}` : ""}
          </p>
        </div>
        <Button size="lg" className="w-full" loading={busy} onClick={join}>Unirme</Button>
      </>
    );
  }

  return (
    <AuthShell>
      <div className="space-y-6">
        <h1 className="text-xl font-semibold tracking-tight">Invitación</h1>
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

export default function InvitationPageWrapper() {
  return (
    <Suspense>
      <InvitationPage />
    </Suspense>
  );
}
