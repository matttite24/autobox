"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { useOrg } from "@/components/providers/org-provider";

export function CreateOrgDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const createOrg = useMutation(api.organizations.create);
  const { setOrgId } = useOrg();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      const id = await createOrg({ name });
      setOrgId(id);
      setName("");
      onOpenChange(false);
      toastManager.add({ type: "success", title: "Taller creado", description: "Ya estás trabajando en el nuevo taller." });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo crear el taller", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>Nuevo taller</DialogTitle>
            <DialogDescription>Cada taller tiene sus propios datos, inventario, ventas y equipo.</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-2">
              <Label htmlFor="new-org-name">Nombre del taller</Label>
              <Input id="new-org-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancelar</DialogClose>
            <Button type="submit" disabled={!name.trim() || saving}>Crear taller</Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
