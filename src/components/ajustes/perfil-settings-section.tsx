"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { useAuthActions } from "@convex-dev/auth/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { UserCircleIcon, Logout01Icon, Mail01Icon, Tick02Icon } from "hugeicons-react";

type Props = { visible: boolean };

export function PerfilSettingsSection({ visible }: Props) {
  const currentUser = useQuery(api.users.currentUser, {});
  const { signOut } = useAuthActions();

  if (!visible) return null;

  const displayName = currentUser?.name ?? currentUser?.email?.split("@")[0] ?? "Usuario";
  const email = currentUser?.email ?? "";

  return (
    <section className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Perfil</h2>
        <p className="text-sm text-muted-foreground">Información de tu cuenta y sesión activa.</p>
      </div>

      {/* Tarjeta de usuario */}
      <div className="rounded-xl border bg-card p-6 space-y-4">
        <div className="flex items-center gap-4">
          <div className="flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
            <UserCircleIcon className="size-8" />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-base truncate">{displayName}</p>
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Mail01Icon className="size-3.5 shrink-0" />
              <span className="truncate">{email}</span>
            </div>
          </div>
        </div>
      </div>

      {currentUser && <NameForm key={currentUser._id} current={currentUser.name ?? ""} />}

      {/* Cerrar sesión */}
      <div className="rounded-xl border bg-card p-6 space-y-3">
        <h3 className="text-sm font-semibold">Sesión</h3>
        <p className="text-sm text-muted-foreground">
          Al cerrar sesión tendrás que volver a ingresar tus credenciales para acceder al sistema.
        </p>
        <Button
          variant="destructive"
          className="gap-2"
          onClick={async () => {
            await signOut();
            // Recarga completa: descarta los datos en caché de esta sesión
            window.location.assign("/login");
          }}
        >
          <Logout01Icon className="size-4" />
          Cerrar sesión
        </Button>
      </div>
    </section>
  );
}

function NameForm({ current }: { current: string }) {
  const updateName = useMutation(api.users.updateName);
  const [name, setName] = useState(current);
  const [saving, setSaving] = useState(false);
  const changed = name.trim() !== current && name.trim().length >= 2;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changed) return;
    setSaving(true);
    try {
      await updateName({ name });
      toastManager.add({ type: "success", title: "Nombre actualizado" });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-xl border bg-card p-6 space-y-2">
      <Label htmlFor="profile-name">Nombre</Label>
      <div className="flex gap-2">
        <Input id="profile-name" autoComplete="name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" disabled={saving || !changed}>
          <Tick02Icon className="size-4" />
          {saving ? "Guardando..." : "Guardar"}
        </Button>
      </div>
    </form>
  );
}
