"use client";

import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { SelectField } from "@/components/ui/select-field";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogClose, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogPopup, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { useOrg } from "@/components/providers/org-provider";

const ROLE_LABEL = { owner: "Propietario", admin: "Administrador", member: "Miembro" } as const;

export function EquipoSettingsSection({ visible }: { visible: boolean }) {
  const { orgId, role } = useOrg();
  const canManage = role === "owner" || role === "admin";
  const isOwner = role === "owner";

  const members = useQuery(api.team.listMembers, visible && orgId ? { orgId } : "skip");
  const invitations = useQuery(api.team.listInvitations, visible && orgId && canManage ? { orgId } : "skip");
  const invite = useMutation(api.team.invite);
  const revoke = useMutation(api.team.revokeInvitation);
  const updateRole = useMutation(api.team.updateMemberRole);
  const removeMember = useMutation(api.team.removeMember);
  const resetPassword = useAction(api.passwords.resetMemberPassword);
  const [temporary, setTemporary] = useState<{ who: string; password: string } | null>(null);
  const [resetting, setResetting] = useState<Id<"memberships"> | null>(null);
  const [asking, setAsking] = useState<{ title: string; description: string; action: string; run: () => void } | null>(null);

  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member">("member");
  const [sending, setSending] = useState(false);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);

  if (!visible || !orgId) return null;

  const fail = (title: string, error: unknown) =>
    toastManager.add({ type: "error", title, description: errorMessage(error, "Inténtalo de nuevo.") });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || sending) return;
    setSending(true);
    try {
      const { token } = await invite({ orgId, email, role: inviteRole });
      setLink({ email: email.trim().toLowerCase(), url: `${window.location.origin}/invitacion?token=${token}` });
      setEmail("");
    } catch (error) {
      fail("No se pudo invitar", error);
    } finally {
      setSending(false);
    }
  };

  const reset = async (membershipId: Id<"memberships">, who: string) => {
    setResetting(membershipId);
    try {
      const { password } = await resetPassword({ membershipId });
      setTemporary({ who, password });
    } catch (error) {
      fail("No se pudo restablecer", error);
    } finally {
      setResetting(null);
    }
  };

  return (
    <section className="mx-auto w-full max-w-3xl space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Equipo</h2>
        <p className="text-sm text-muted-foreground">Quién tiene acceso a este taller.</p>
      </div>

      {canManage && (
        <form onSubmit={submit} className="rounded-xl border bg-card p-6 space-y-3">
          <h3 className="text-sm font-semibold">Invitar persona</h3>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-2">
              <Label htmlFor="invite-email">Correo</Label>
              <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="persona@correo.com" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="invite-role">Rol</Label>
              <SelectField
                id="invite-role"
                className="w-44"
                value={inviteRole}
                options={[{ value: "member", label: "Miembro" }, ...(isOwner ? [{ value: "admin", label: "Administrador" }] : [])]}
                onChange={(next) => setInviteRole(next as "admin" | "member")}
              />
            </div>
            <Button type="submit" disabled={!email.trim() || sending}>Invitar</Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Se crea un enlace para que se lo envíes. Sirve 7 días y solo con ese correo. Invitar de nuevo cambia el enlace.
          </p>
          {link && (
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
              <p className="text-xs">Enlace para <strong>{link.email}</strong>. No se vuelve a mostrar.</p>
              <div className="flex gap-2">
                <Input readOnly value={link.url} aria-label="Enlace de invitación" onFocus={(e) => e.target.select()} />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    navigator.clipboard.writeText(link.url).then(
                      () => toastManager.add({ type: "success", title: "Enlace copiado" }),
                      (error) => fail("No se pudo copiar", error),
                    )
                  }
                >
                  Copiar
                </Button>
              </div>
            </div>
          )}
        </form>
      )}

      <div className="rounded-xl border bg-card divide-y">
        {(members ?? []).map((m) => {
          const canChangeRole = isOwner && m.role !== "owner";
          const canRemove = m.isMe ? true : canManage && m.role !== "owner" && (m.role === "member" || isOwner);
          return (
            <div key={m.membershipId} className="flex items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {m.name ?? m.email ?? "Usuario"} {m.isMe && <span className="text-muted-foreground">(tú)</span>}
                </p>
                {m.name && <p className="truncate text-xs text-muted-foreground">{m.email}</p>}
              </div>
              {canChangeRole ? (
                <SelectField
                  label={`Rol de ${m.name ?? m.email}`}
                  className="w-44"
                  value={m.role}
                  options={[{ value: "member", label: "Miembro" }, { value: "admin", label: "Administrador" }]}
                  onChange={(next) =>
                    updateRole({ membershipId: m.membershipId, role: next as "admin" | "member" }).catch((err) => fail("No se pudo cambiar el rol", err))
                  }
                />
              ) : (
                <span className="text-sm text-muted-foreground">{ROLE_LABEL[m.role]}</span>
              )}
              {isOwner && !m.isMe && m.role !== "owner" && (
                <Button
                  variant="outline"
                  size="sm"
                  loading={resetting === m.membershipId}
                  disabled={resetting !== null}
                  onClick={() => {
                    const who = m.name ?? m.email ?? "esta persona";
                    setAsking({ title: "¿Restablecer la contraseña?", description: `Se cerrarán las sesiones de ${who}.`, action: "Restablecer", run: () => reset(m.membershipId, who) });
                  }}
                >
                  Restablecer clave
                </Button>
              )}
              {canRemove && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setAsking({
                      title: m.isMe ? "¿Salir de este taller?" : "¿Quitar a esta persona?",
                      description: m.isMe ? "Perderás el acceso a sus datos." : `${m.name ?? m.email ?? "Esta persona"} perderá el acceso al taller.`,
                      action: m.isMe ? "Salir" : "Quitar",
                      run: () => removeMember({ membershipId: m.membershipId }).catch((err) => fail("No se pudo quitar", err)),
                    })
                  }
                >
                  {m.isMe ? "Salir" : "Quitar"}
                </Button>
              )}
            </div>
          );
        })}
      </div>

      {canManage && (invitations?.length ?? 0) > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Invitaciones pendientes</h3>
          <div className="rounded-xl border bg-card divide-y">
            {invitations!.map((i) => (
              <div key={i._id} className="flex items-center gap-3 p-4">
                <span className="min-w-0 flex-1 truncate text-sm">{i.email}</span>
                <span className="text-sm text-muted-foreground">{ROLE_LABEL[i.role]}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => revoke({ invitationId: i._id as Id<"invitations"> }).catch((err) => fail("No se pudo cancelar", err))}
                >
                  Cancelar
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}
      <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking?.title}</AlertDialogTitle>
            <AlertDialogDescription>{asking?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
            <AlertDialogClose render={<Button variant="destructive" type="button">{asking?.action}</Button>} onClick={() => asking?.run()} />
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      <Dialog open={temporary !== null} onOpenChange={(open) => !open && setTemporary(null)}>
        <DialogPopup>
          <DialogHeader>
            <DialogTitle>Contraseña temporal</DialogTitle>
            <DialogDescription>Entrégasela a {temporary?.who}. No se volverá a mostrar.</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <p className="select-all rounded-lg border bg-muted px-4 py-3 text-center font-mono text-lg tracking-widest">{temporary?.password}</p>
          </DialogPanel>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                navigator.clipboard
                  .writeText(temporary?.password ?? "")
                  .then(() => toastManager.add({ type: "success", title: "Copiada" }))
                  .catch((err) => fail("No se pudo copiar", err))
              }
            >
              Copiar
            </Button>
            <Button onClick={() => setTemporary(null)}>Listo</Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </section>
  );
}
