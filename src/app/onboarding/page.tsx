"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { Store01Icon } from "hugeicons-react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { AuthShell } from "@/components/auth/auth-shell";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { useOrg } from "@/components/providers/org-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";

const ROLE_LABELS = { admin: "Administrador", member: "Miembro" } as const;

/** Primer paso de una cuenta sin taller: unirse al que la invitó o crear el suyo. */
export default function OnboardingPage() {
  const router = useRouter();
  const { signOut } = useAuthActions();
  const { setOrgId, orgs, needsOnboarding, isLoading } = useOrg();
  const user = useQuery(api.users.currentUser);
  const invitations = useQuery(api.organizations.myInvitations);
  const createOrg = useMutation(api.organizations.create);
  const acceptInvitation = useMutation(api.organizations.acceptInvitation);

  const [name, setName] = useState("");
  const [wantsOwn, setWantsOwn] = useState(false);
  const [busy, setBusy] = useState<"create" | Id<"invitations"> | null>(null);
  const [error, setError] = useState("");

  // Quien ya tiene taller (o lo acaban de agregar) no se queda aquí
  const hasOrg = orgs.length > 0;
  useEffect(() => {
    if (hasOrg) router.replace("/inicio");
  }, [hasOrg, router]);

  const run = async (key: "create" | Id<"invitations">, action: () => Promise<Id<"organizations">>) => {
    setBusy(key);
    setError("");
    try {
      setOrgId(await action());
    } catch (err) {
      setError(errorMessage(err, "No se pudo completar. Inténtalo de nuevo."));
      setBusy(null);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    window.location.assign("/login");
  };

  const ready = !isLoading || needsOnboarding;
  if (!ready || !user || hasOrg || invitations === undefined) {
    return (
      <div className="flex min-h-svh flex-1 items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }

  const showInvitations = invitations.length > 0 && !wantsOwn;

  return (
    <AuthShell>
      <div className="space-y-6">
        <h1 className="text-xl font-semibold tracking-tight">
          {showInvitations ? "Tienes una invitación" : "Nombra tu taller"}
        </h1>

        {error && (
          <Alert variant="error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {showInvitations ? (
          <>
            <ul className="space-y-3">
              {invitations.map((invitation) => (
                <li key={invitation._id} className="flex items-center justify-between gap-3 rounded-xl border bg-card p-4">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{invitation.orgName}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {ROLE_LABELS[invitation.role]}
                      {invitation.invitedBy ? ` · Invita ${invitation.invitedBy}` : ""}
                    </p>
                  </div>
                  <Button
                    loading={busy === invitation._id}
                    disabled={busy !== null}
                    onClick={() => run(invitation._id, () => acceptInvitation({ invitationId: invitation._id }))}
                  >
                    Unirme
                  </Button>
                </li>
              ))}
            </ul>
            <Button variant="link" className="w-full text-muted-foreground" disabled={busy !== null} onClick={() => setWantsOwn(true)}>
              Crear otro taller
            </Button>
          </>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) run("create", () => createOrg({ name }));
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="org-name" className="sr-only">Nombre del taller</Label>
              <InputGroup>
                <Input id="org-name" placeholder="Ej: Taller Martínez" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus />
                <InputGroupAddon>
                  <Store01Icon aria-hidden="true" />
                </InputGroupAddon>
              </InputGroup>
            </div>
            <Button type="submit" size="lg" className="w-full" loading={busy === "create"} disabled={!name.trim()}>
              Crear taller
            </Button>
            {invitations.length > 0 && (
              <Button variant="link" className="w-full text-muted-foreground" disabled={busy !== null} onClick={() => setWantsOwn(false)}>
                Ver invitaciones
              </Button>
            )}
          </form>
        )}

        <p className="text-xs text-muted-foreground">
          {user.email} ·{" "}
          <button type="button" onClick={handleSignOut} className="font-medium text-foreground underline-offset-4 hover:underline">
            Salir
          </button>
        </p>
      </div>
    </AuthShell>
  );
}
