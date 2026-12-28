"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Drawer, DrawerClose, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select-field";
import { Textarea } from "@/components/ui/textarea";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { useDebounce } from "@/hooks/use-debounce";
import { usePeople } from "@/hooks/use-people";

export type AppointmentDraft = {
  id?: Id<"appointments">;
  date: string;
  time?: string;
  clientId?: Id<"clients">;
  vehicleId?: Id<"vehicles">;
  clientName?: string;
  phone?: string;
  reason?: string;
};

/** Alta y edición de una cita. `draft` se conserva al cerrar para que el panel salga con animación. */
export function AppointmentForm({ open, draft, onClose }: { open: boolean; draft: AppointmentDraft; onClose: () => void }) {
  const { orgId } = useOrg();
  const { assetLabel } = useAssetConfig();
  const save = useMutation(api.appointments.save);
  const [form, setForm] = useState(draft);
  const [saving, setSaving] = useState(false);

  // Cada apertura parte del borrador recibido (ajuste de estado durante el render)
  const [prev, setPrev] = useState(draft);
  if (draft !== prev) {
    setPrev(draft);
    setForm(draft);
  }
  const set = (patch: Partial<AppointmentDraft>) => setForm((current) => ({ ...current, ...patch }));

  const term = useDebounce((form.clientName ?? "").trim(), 250);
  const results = usePeople(open && !form.clientId && term ? orgId : undefined, { role: "Cliente", term, withPlates: true });
  const matches = !form.clientId && term ? (results ?? []).slice(0, 5) : [];
  const vehicles = useQuery(api.vehicles.getByClient, orgId && form.clientId ? { orgId, clientId: form.clientId } : "skip");
  const vehicleName = (v: { make: string; model: string; plate: string }) => `${v.make} ${v.model}${v.plate ? ` · ${v.plate}` : ""}`;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!orgId) return;
    setSaving(true);
    try {
      await save({
        orgId,
        id: form.id,
        date: form.date,
        time: form.time || undefined,
        clientId: form.clientId,
        vehicleId: form.vehicleId,
        clientName: form.clientName ?? "",
        phone: form.phone,
        reason: form.reason ?? "",
      });
      toastManager.add({ type: "success", title: form.id ? "Cita actualizada" : "Cita agendada" });
      onClose();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar la cita", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer position="right" open={open} onOpenChange={(next) => !next && onClose()}>
      <DrawerPopup variant="straight" className="w-full sm:max-w-md">
        <DrawerHeader>
          <DrawerTitle>{form.id ? "Editar cita" : "Nueva cita"}</DrawerTitle>
        </DrawerHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DrawerPanel className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="cita-fecha">Día</Label>
                <DateField id="cita-fecha" value={form.date} onChange={(date) => set({ date })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cita-hora">Hora (opcional)</Label>
                <Input id="cita-hora" type="time" value={form.time ?? ""} onChange={(e) => set({ time: e.target.value })} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cita-cliente">Cliente</Label>
              <Input
                id="cita-cliente"
                autoComplete="off"
                placeholder="Nombre, teléfono o placa"
                value={form.clientName ?? ""}
                onChange={(e) => set({ clientName: e.target.value, clientId: undefined, vehicleId: undefined })}
              />
              {matches.map((client) => (
                <button
                  key={client._id}
                  type="button"
                  onClick={() => set({ clientId: client._id, clientName: client.name, phone: client.phone ?? form.phone, vehicleId: undefined })}
                  className="flex w-full flex-col rounded-lg border px-3 py-2 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span className="break-words text-sm font-medium">{client.name}</span>
                  {client.phone && <span className="text-xs text-muted-foreground">{client.phone}</span>}
                </button>
              ))}
              {!form.clientId && <p className="text-xs text-muted-foreground">Si no está registrado, escribe su nombre y teléfono.</p>}
            </div>
            {form.clientId && (vehicles?.length ?? 0) > 0 && (
              <div className="space-y-1.5">
                <Label>{assetLabel}</Label>
                <SelectField
                  label={assetLabel}
                  className="w-full"
                  value={form.vehicleId ?? ""}
                  options={[{ value: "", label: "Sin especificar" }, ...(vehicles ?? []).map((v) => ({ value: v._id as string, label: vehicleName(v) }))]}
                  onChange={(value) => set({ vehicleId: (value || undefined) as Id<"vehicles"> | undefined })}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="cita-telefono">Teléfono (opcional)</Label>
              <Input id="cita-telefono" type="tel" value={form.phone ?? ""} onChange={(e) => set({ phone: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cita-motivo">¿Para qué viene?</Label>
              <Textarea id="cita-motivo" rows={3} placeholder="Cambio de aceite, revisión de frenos…" value={form.reason ?? ""} onChange={(e) => set({ reason: e.target.value })} />
            </div>
          </DrawerPanel>
          <DrawerFooter>
            <DrawerClose render={<Button type="button" variant="ghost" />}>Cancelar</DrawerClose>
            <Button type="submit" loading={saving}>{form.id ? "Guardar cambios" : "Agendar"}</Button>
          </DrawerFooter>
        </form>
      </DrawerPopup>
    </Drawer>
  );
}
