"use client";

import { useEffect, useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldLabel } from "@/components/ui/field";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import {
  Drawer,
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerPopup,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { toastManager } from "@/components/ui/toast";
import { useOrg } from "@/components/providers/org-provider";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { useDebounce } from "@/hooks/use-debounce";
import { useDeferredOpen } from "@/hooks/use-deferred-open";
import { VEHICLE_COLORS } from "@/lib/vehicle-colors";
import { cn } from "@/lib/utils";
import { Search01Icon, UserAdd01Icon } from "hugeicons-react";

export type VehicleDoc = {
  _id: Id<"vehicles">;
  _creationTime: number;
  clientId?: Id<"clients">;
  pendingOwner?: string;
  plate: string;
  make: string;
  model: string;
  version?: string;
  year?: number;
  color?: string;
  vin?: string;
  serialNumber?: string;
  engineSize?: string;
  tireSize?: string;
  mileage?: number;
  nextMileage?: number;
  notes?: string;
  pin?: string;
  clientName?: string;
  clientData?: import("@convex/_generated/dataModel").Doc<"clients"> | null;
};

interface VehiculoFormProps {
  vehicle?: VehicleDoc;
  trigger?: React.ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCreated?: (id: string) => void;
  /** Propietario ya elegido para un vehículo nuevo (p. ej. desde el perfil del cliente). */
  defaultClient?: { _id: Id<"clients">; name: string };
}

export function VehiculoForm({ vehicle, trigger, open: openProp, onOpenChange, onCreated, defaultClient }: VehiculoFormProps) {
  const { orgId } = useOrg();
  const config = useAssetConfig();
  const createVehicle = useMutation(api.vehicles.create);
  const updateVehicle = useMutation(api.vehicles.update);
  const createClient = useMutation(api.clients.create);

  const [openInternal, setOpenInternal] = useState(false);
  // Una instancia que se monta ya abierta (edición desde una tarjeta) se difiere para que el panel anime
  const deferredOpen = useDeferredOpen(openProp);
  const open = deferredOpen !== undefined ? deferredOpen : openInternal;
  const setOpen = (v: boolean) => { setOpenInternal(v); onOpenChange?.(v); };
  const [submitting, setSubmitting] = useState(false);

  // Los valores parten del vehículo desde el primer render (sin parpadeo de un formulario vacío al abrir)
  const initial = {
    clientId: (vehicle?.clientId ?? defaultClient?._id ?? "") as Id<"clients"> | "",
    clientName: vehicle?.clientName ?? defaultClient?.name ?? "",
    plate: vehicle?.plate ?? "",
    make: vehicle?.make ?? "",
    model: vehicle?.model ?? "",
    version: vehicle?.version ?? "",
    notes: vehicle?.notes ?? "",
    pin: vehicle?.pin ?? "",
    year: vehicle?.year?.toString() ?? "",
    color: vehicle?.color ?? "",
    vin: vehicle?.vin ?? "",
    serialNumber: vehicle?.serialNumber ?? "",
    engineSize: vehicle?.engineSize ?? "",
    tireSize: vehicle?.tireSize ?? "",
    mileage: vehicle?.mileage?.toString() ?? "",
    nextMileage: vehicle?.nextMileage?.toString() ?? "",
  };
  const [form, setForm] = useState(initial);
  const set = <K extends keyof typeof initial>(key: K, value: (typeof initial)[K]) => setForm((f) => ({ ...f, [key]: value }));

  // Cliente: búsqueda en el servidor y alta rápida (nombre y teléfono; el correo es opcional)
  // Con propietario pendiente, se busca de entrada el nombre que traía el archivo
  const [clientSearch, setClientSearch] = useState(vehicle?.clientId ? "" : (vehicle?.pendingOwner ?? ""));
  const ownerOptional = Boolean(vehicle && !vehicle.clientId);
  const plateOptional = Boolean(vehicle && !vehicle.plate);
  const term = useDebounce(clientSearch.trim(), 250);
  const results = useQuery(api.clients.get, orgId && term ? { orgId, type: "Cliente", searchTerm: term } : "skip");
  const matches = (results ?? []).slice(0, 6);
  const [newClient, setNewClient] = useState<{ name: string; phone: string; email: string } | null>(null);
  const [creatingClient, setCreatingClient] = useState(false);

  // Cada apertura parte de lo guardado: ni datos viejos ni lo que se escribió y se canceló
  useEffect(() => {
    if (open) queueMicrotask(() => { setForm(initial); setClientSearch(vehicle?.clientId ? "" : (vehicle?.pendingOwner ?? "")); setNewClient(null); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pickClient = (client: { _id: Id<"clients">; name: string }) => {
    setForm((f) => ({ ...f, clientId: client._id, clientName: client.name }));
    setClientSearch("");
    setNewClient(null);
  };

  const submitNewClient = async () => {
    if (!orgId || !newClient?.name.trim()) return;
    setCreatingClient(true);
    try {
      const id = await createClient({
        orgId,
        roles: ["Cliente"],
        name: newClient.name.trim(),
        phone: newClient.phone.trim() || undefined,
        email: newClient.email.trim() || undefined,
      });
      toastManager.add({ type: "success", title: "Cliente creado", description: newClient.name.trim() });
      pickClient({ _id: id, name: newClient.name.trim() });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo crear el cliente", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setCreatingClient(false);
    }
  };

  const isEditing = !!vehicle;
  const isFormValid = Boolean((form.clientId || ownerOptional) && form.make.trim() && form.model.trim() && (!config.useIdentifier || plateOptional || form.plate.trim()));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) return;
    setSubmitting(true);
    const payload = {
      clientId: form.clientId || undefined,
      make: form.make.trim(),
      model: form.model.trim(),
      // Siempre se envía: así, al vaciar el campo, se borra
      version: form.version.trim(),
      notes: form.notes.trim(),
      pin: form.pin.trim(),
      // Al editar se conserva el identificador existente; solo un vehículo nuevo recibe uno generado
      plate: config.useIdentifier ? form.plate.trim().toUpperCase() : (vehicle?.plate ?? `SN-${Date.now().toString().slice(-6)}`),
      year: config.useYear && form.year ? parseInt(form.year) : undefined,
      color: config.useColor && form.color ? form.color : undefined,
      vin: config.useVIN && form.vin ? form.vin.trim().toUpperCase() : undefined,
      serialNumber: config.useSerial && form.serialNumber ? form.serialNumber.trim().toUpperCase() : undefined,
      engineSize: config.useEngineSize && form.engineSize ? form.engineSize.trim() : undefined,
      tireSize: config.useTireSize && form.tireSize ? form.tireSize.trim() : undefined,
      mileage: config.useMileage && form.mileage ? parseInt(form.mileage) : undefined,
      nextMileage: config.useMileage && form.nextMileage ? parseInt(form.nextMileage) : undefined,
    };
    try {
      if (vehicle) {
        // Un campo que el taller usa y quedó vacío se manda como «borrar»; uno que no usa no se toca
        const erase = <T,>(used: boolean, value: T | undefined) => (used ? (value ?? null) : undefined);
        await updateVehicle({
          id: vehicle._id,
          ...payload,
          year: erase(config.useYear, payload.year),
          color: erase(config.useColor, payload.color),
          vin: erase(config.useVIN, payload.vin),
          serialNumber: erase(config.useSerial, payload.serialNumber),
          engineSize: erase(config.useEngineSize, payload.engineSize),
          tireSize: erase(config.useTireSize, payload.tireSize),
          mileage: erase(config.useMileage, payload.mileage),
          nextMileage: erase(config.useMileage, payload.nextMileage),
        });
        toastManager.add({ type: "success", title: `${config.assetLabel} actualizado`, description: "Los cambios han sido guardados." });
      } else {
        if (!orgId) throw new Error("Org ID required");
        if (!form.clientId) return;
        const id = await createVehicle({ ...payload, clientId: form.clientId, orgId });
        onCreated?.(id);
        toastManager.add({ type: "success", title: `${config.assetLabel} creado`, description: `El ${config.assetLabel.toLowerCase()} ha sido registrado exitosamente.` });
      }
      setOpen(false);
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, `Hubo un problema al guardar el ${config.assetLabel.toLowerCase()}.`) });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer position="right" open={open} onOpenChange={setOpen}>
      {openProp === undefined && (
        <DrawerTrigger
          render={
            trigger ?? (
              <Button className="gap-2">
                <config.AssetIcon className="size-4" />
                Nuevo {config.assetLabel}
              </Button>
            )
          }
        />
      )}
      <DrawerPopup variant="straight" className="w-full sm:max-w-md">
        <DrawerHeader className="shrink-0 px-6 pb-3 pt-5 text-left">
          <DrawerTitle>{isEditing ? `Editar ${config.assetLabel}` : `Nuevo ${config.assetLabel}`}</DrawerTitle>
          <DrawerDescription>
            {isEditing ? "Modifica los datos a continuación." : `Registra un nuevo ${config.assetLabel.toLowerCase()} en el sistema.`}
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex-1 min-h-0 overflow-y-auto">
          <form id="vehiculo-form" onSubmit={handleSubmit} className="space-y-5 px-6 pb-4">
            {/* Propietario */}
            <Field>
              <FieldLabel>Propietario</FieldLabel>
              {form.clientId ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-2">
                  <p className="truncate text-sm font-medium">{form.clientName || "Cliente"}</p>
                  <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setForm((f) => ({ ...f, clientId: "", clientName: "" }))}>
                    Cambiar
                  </Button>
                </div>
              ) : newClient ? (
                <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field className="sm:col-span-2">
                      <FieldLabel>Nombre</FieldLabel>
                      <Input autoFocus value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} />
                    </Field>
                    <Field>
                      <FieldLabel>Teléfono</FieldLabel>
                      <Input value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} />
                    </Field>
                    <Field>
                      <FieldLabel>Correo (opcional)</FieldLabel>
                      <Input type="email" value={newClient.email} onChange={(e) => setNewClient({ ...newClient, email: e.target.value })} />
                    </Field>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setNewClient(null)}>Cancelar</Button>
                    <Button type="button" size="sm" disabled={creatingClient || !newClient.name.trim()} onClick={submitNewClient}>
                      {creatingClient ? "Guardando..." : "Guardar cliente"}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="relative">
                    <Search01Icon className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      placeholder="Buscar por nombre, cédula o teléfono"
                      value={clientSearch}
                      onChange={(e) => setClientSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if (matches[0]) pickClient(matches[0]);
                          else if (clientSearch.trim()) setNewClient({ name: clientSearch.trim(), phone: "", email: "" });
                        }
                      }}
                    />
                  </div>
                  {matches.length > 0 && (
                    <div className="max-h-44 space-y-1 overflow-y-auto" role="listbox">
                      {matches.map((client) => (
                        <button
                          key={client._id}
                          type="button"
                          role="option"
                          aria-selected={false}
                          onClick={() => pickClient(client)}
                          className="flex w-full flex-col rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted/40"
                        >
                          <span className="truncate text-sm font-medium">{client.name}</span>
                          {(client.documentId || client.phone) && <span className="text-xs text-muted-foreground">{[client.documentId, client.phone].filter(Boolean).join(" · ")}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                  {term !== "" && results !== undefined && matches.length === 0 && (
                    <p className="px-1 text-sm text-muted-foreground">Sin resultados para «{term}».</p>
                  )}
                  <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => setNewClient({ name: clientSearch.trim(), phone: "", email: "" })}>
                    <UserAdd01Icon className="size-4" />
                    {clientSearch.trim() ? `Crear cliente «${clientSearch.trim()}»` : "Nuevo cliente"}
                  </Button>
                </div>
              )}
            </Field>

            <div className="grid grid-cols-2 gap-4">
              <Field>
                <FieldLabel>Marca</FieldLabel>
                <Input value={form.make} onChange={(e) => set("make", e.target.value)} required />
              </Field>
              <Field>
                <FieldLabel>Modelo</FieldLabel>
                <Input value={form.model} onChange={(e) => set("model", e.target.value)} required />
              </Field>
              <Field>
                <FieldLabel>Versión (opcional)</FieldLabel>
                <Input value={form.version} onChange={(e) => set("version", e.target.value)} placeholder="ej: LT, Sport, 4x4" />
              </Field>
              {config.useIdentifier && (
                <Field>
                  <FieldLabel>{config.identifierLabel}</FieldLabel>
                  <Input value={form.plate} onChange={(e) => set("plate", e.target.value.toUpperCase())} className="font-mono tracking-widest" required={!plateOptional} />
                </Field>
              )}
              {config.useYear && (
                <Field>
                  <FieldLabel>Año</FieldLabel>
                  <Input type="number" inputMode="numeric" value={form.year} onChange={(e) => set("year", e.target.value)} />
                </Field>
              )}
              {config.useVIN && (
                <Field>
                  <FieldLabel>VIN / Chasis</FieldLabel>
                  <Input value={form.vin} onChange={(e) => set("vin", e.target.value.toUpperCase())} maxLength={17} className="font-mono text-sm" />
                </Field>
              )}
              {config.useSerial && (
                <Field>
                  <FieldLabel>Nº de serie</FieldLabel>
                  <Input value={form.serialNumber} onChange={(e) => set("serialNumber", e.target.value.toUpperCase())} className="font-mono text-sm" />
                </Field>
              )}
              {config.useEngineSize && (
                <Field>
                  <FieldLabel>Cilindrada / Motor</FieldLabel>
                  <Input value={form.engineSize} onChange={(e) => set("engineSize", e.target.value)} placeholder="ej: 150cc, 2.0L" />
                </Field>
              )}
              {config.useTireSize && (
                <Field>
                  <FieldLabel>Talla de neumático</FieldLabel>
                  <Input value={form.tireSize} onChange={(e) => set("tireSize", e.target.value)} placeholder="ej: 120/70-17" />
                </Field>
              )}
            </div>

            {config.useMileage && (
              <div className="grid grid-cols-2 gap-4">
                <Field>
                  <FieldLabel>Kilometraje actual</FieldLabel>
                  <Input type="number" inputMode="numeric" min={0} value={form.mileage} onChange={(e) => set("mileage", e.target.value)} />
                </Field>
                <Field>
                  <FieldLabel>Próximo servicio (km)</FieldLabel>
                  <Input type="number" inputMode="numeric" min={0} value={form.nextMileage} onChange={(e) => set("nextMileage", e.target.value)} />
                </Field>
              </div>
            )}

            {config.useColor && (
              <Field>
                <FieldLabel>Color{form.color ? ` · ${form.color}` : ""}</FieldLabel>
                <div className="flex flex-wrap gap-1.5">
                  {VEHICLE_COLORS.map(({ label, hex, border }) => {
                    const selected = form.color === label;
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => set("color", selected ? "" : label)}
                        className={cn(
                          "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
                          selected ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "bg-background hover:border-primary/40",
                        )}
                      >
                        <span className={cn("size-3.5 shrink-0 rounded-full", border && "border")} style={{ backgroundColor: hex }} />
                        {label}
                      </button>
                    );
                  })}
                </div>
              </Field>
            )}

            <Field>
              <FieldLabel>PIN (opcional)</FieldLabel>
              <Input value={form.pin} onChange={(e) => set("pin", e.target.value)} autoComplete="off" className="font-mono" />
            </Field>

            <Field>
              <FieldLabel>Notas (opcional)</FieldLabel>
              <Textarea value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Cualquier dato extra" rows={3} />
            </Field>
          </form>
        </div>

        <DrawerFooter className="shrink-0 flex-row justify-end gap-2 border-t px-6 py-3">
          <DrawerClose render={<Button variant="ghost">Cancelar</Button>} />
          <Button type="submit" form="vehiculo-form" disabled={!isFormValid || submitting}>
            {submitting ? "Guardando..." : `Guardar ${config.assetLabel}`}
          </Button>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  );
}
