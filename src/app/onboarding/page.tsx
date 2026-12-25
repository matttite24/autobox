"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { Store01Icon } from "hugeicons-react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { AuthShell } from "@/components/auth/auth-shell";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { useOrg } from "@/components/providers/org-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";

/** Primer paso de una cuenta sin taller: crear el suyo. A uno ajeno se entra con su enlace de invitación. */
export default function OnboardingPage() {
  const router = useRouter();
  const { signOut } = useAuthActions();
  const { setOrgId, orgs, needsOnboarding, isLoading } = useOrg();
  const user = useQuery(api.users.currentUser);
  const createOrg = useMutation(api.organizations.create);

  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Quien ya tiene taller (o lo acaban de agregar) no se queda aquí
  const hasOrg = orgs.length > 0;
  useEffect(() => {
    if (hasOrg) router.replace("/inicio");
  }, [hasOrg, router]);

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      setOrgId(await createOrg({ name }));
    } catch (err) {
      setError(errorMessage(err, "No se pudo completar. Inténtalo de nuevo."));
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    window.location.assign("/login");
  };

  const ready = !isLoading || needsOnboarding;
  if (!ready || !user || hasOrg) {
    return (
      <div className="flex min-h-svh flex-1 items-center justify-center">
        <Spinner className="size-6" />
      </div>
    );
  }

  return (
    <AuthShell>
      <div className="space-y-6">
        <h1 className="text-xl font-semibold tracking-tight">
          Nombra tu taller
        </h1>

        {error && (
          <Alert variant="error">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) create();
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
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!name.trim()}>
            Crear taller
          </Button>
          <p className="text-xs text-muted-foreground">¿Te invitaron a un taller? Abre el enlace que te enviaron.</p>
        </form>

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
