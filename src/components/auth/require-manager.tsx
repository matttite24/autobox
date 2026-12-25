"use client";

import { useOrg } from "@/components/providers/org-provider";
import { Spinner } from "@/components/ui/spinner";

/** Pantallas solo para propietario y administradores. El permiso real lo comprueba el servidor. */
export function RequireManager({ children }: { children: React.ReactNode }) {
  const { role, isManager } = useOrg();

  if (!role) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-10">
        <Spinner className="size-6" />
      </div>
    );
  }
  if (!isManager) {
    return <p className="p-10 text-center text-sm text-muted-foreground">Esta sección es solo para el propietario y los administradores.</p>;
  }
  return children;
}
