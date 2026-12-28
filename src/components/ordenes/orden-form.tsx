"use client";

import { PrintTemplateButton } from "@/components/documentos/print-template-button";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { usePeople } from "@/hooks/use-people";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Drawer,
  DrawerClose,
  DrawerFooter,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import { toastManager } from "@/components/ui/toast";
import { useOrg } from "@/components/providers/org-provider";
import { useDebounce } from "@/hooks/use-debounce";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { AssignmentFields } from "@/components/ordenes/order-assignment";
import { cn } from "@/lib/utils";
import { formatDelivery } from "@/lib/format-delivery";
import { VEHICLE_COLORS } from "@/lib/vehicle-colors";
import { CloseIcon, PlusIcon, SearchIcon, CheckIcon, UserPlusIcon } from "@/components/icons";

// ─── Tipos y estado del formulario ─────────────────────────────────────────────
type NewVehicle = {
  make: string;
  model: string;
  version: string;
  year: string;
  plate: string;
  color: string;
  vin: string;
  serialNumber: string;
  engineSize: string;
  tireSize: string;
};

type FormData = {
  clientId: Id<"clients"> | "";
  clientName: string;
  vehicleId: Id<"vehicles"> | "";
  isNewVehicle: boolean;
  newVehicle: NewVehicle;
  reasons: string[];
  inspection: string;
  mileage: string;
  assignedWorkerId?: Id<"clients">;
  estimatedDeliveryDate?: number;
};

const EMPTY_VEHICLE: NewVehicle = { make: "", model: "", version: "", year: "", plate: "", color: "", vin: "", serialNumber: "", engineSize: "", tireSize: "" };

const EMPTY: FormData = {
  clientId: "",
  clientName: "",
  vehicleId: "",
  isNewVehicle: false,
  newVehicle: EMPTY_VEHICLE,
  reasons: [],
  inspection: "",
  mileage: "",
};

const COLORS = VEHICLE_COLORS;

/** Los motivos se guardan como una lista de guiones, igual que en el detalle de la orden. */
const parseReasons = (text?: string) =>
  (text ?? "")
    .split("\n")
    .map((line) => line.trim().replace(/^-\s*/, ""))
    .filter(Boolean);
const joinReasons = (reasons: string[]) => reasons.map((reason) => `- ${reason}`).join("\n");

/** Lo que no venga se completa en el formulario. */
export type OrderPrefill = { clientId?: Id<"clients">; clientName: string; vehicleId?: Id<"vehicles">; mileage?: number; reasons?: string[]; appointmentId?: Id<"appointments"> };

interface OrdenFormProps {
  trigger?: React.ReactElement | null;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  kind?: "orden" | "cotizacion";
  /** Parte de un cliente y un vehículo ya elegidos (p. ej. "Nueva orden" desde la tarjeta de un vehículo). */
  prefill?: OrderPrefill;
  orderToEdit?: {
    _id: Id<"work_orders">;
    clientId: Id<"clients">;
    clientName?: string;
    vehicleId?: Id<"vehicles">;
    symptoms?: string;
    issue?: string;
    inspection?: string;
    mileage?: number;
    nextMileage?: number;
  };
}

// ─── Sección numerada: abierta muestra su contenido, cerrada un resumen ───────
function Section({
  n,
  title,
  done,
  open,
  locked,
  hint,
  summary,
  onEdit,
  children,
}: {
  n: number;
  title: string;
  done: boolean;
  open: boolean;
  locked?: boolean;
  /** Qué falta para desbloquear la sección (solo se muestra bloqueada). */
  hint?: string;
  summary?: React.ReactNode;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-xl border bg-card transition-colors", locked && "opacity-75")}>
      <div className="flex items-center gap-3 px-4 py-3">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
            done ? "bg-success text-white" : open ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          {done ? <CheckIcon className="size-3.5" /> : n}
        </span>
        <h3 className="text-sm font-semibold">{title}</h3>
        {!open && locked && hint && <div className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{hint}</div>}
        {!open && summary && <div className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{summary}</div>}
        {!open && done && (
          <Button type="button" variant="ghost" size="xs" className="ml-auto shrink-0 text-muted-foreground" onClick={onEdit}>
            Cambiar
          </Button>
        )}
      </div>
      {open && <div className="space-y-4 border-t px-4 py-4">{children}</div>}
    </section>
  );
}

// ─── Resumen en vivo de lo que se está armando ────────────────────────────────
function SummaryRow({ label, value, missing }: { label: string; value?: React.ReactNode; missing?: boolean }) {
  return (
    <div className="flex items-baseline gap-3 py-1.5 text-sm">
      <dt className="w-24 shrink-0 text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("min-w-0 flex-1", value ? "font-medium text-foreground" : missing ? "text-warning-foreground" : "text-muted-foreground")}>
        {value ?? (missing ? "Falta" : "—")}
      </dd>
    </div>
  );
}

// ─── Formulario ────────────────────────────────────────────────────────────────
export function OrdenForm({ trigger, open: externalOpen, onOpenChange: externalOnOpenChange, orderToEdit, kind = "orden", prefill }: OrdenFormProps) {
  const { orgId } = useOrg();
  const config = useAssetConfig();
  const createOrder = useMutation(api.work_orders.create);
  const createCotizacion = useMutation(api.work_orders.createCotizacion);
  const updateOrderDetails = useMutation(api.work_orders.updateDetails);
  const createVehicle = useMutation(api.vehicles.create);
  const removeVehicle = useMutation(api.vehicles.remove);
  const createClient = useMutation(api.clients.create);

  const [form, setForm] = useState<FormData>(EMPTY);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  // Orden recién creada, para ofrecer su ticket de ingreso
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [internalOpen, setInternalOpen] = useState(false);
  const [reasonDraft, setReasonDraft] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [newClient, setNewClient] = useState<{ name: string; phone: string; email: string } | null>(null);
  const [creatingClient, setCreatingClient] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = externalOnOpenChange ?? setInternalOpen;
  const isEdit = Boolean(orderToEdit);
  const isCotizacion = kind === "cotizacion";
  const asset = config.assetLabel.toLowerCase();

  // Al escribir se carga la lista una vez y se filtra aquí: cada letra no vuelve a leer la base
  const term = useDebounce(clientSearch.trim(), 250);
  const results = usePeople(orgId, { role: "Cliente", term, withPlates: true });
  const matches = (results ?? []).slice(0, 8);
  const vehicles = useQuery(
    api.vehicles.getByClient,
    orgId && form.clientId ? { orgId, clientId: form.clientId } : "skip",
  );

  // Vehículos importados sin propietario: se pueden elegir y se asignan al guardar la orden
  const unassigned = useQuery(api.vehicles.unassigned, orgId && open ? { orgId } : "skip");
  const [orphanSearch, setOrphanSearch] = useState("");
  const orphan = unassigned?.find((v) => v._id === form.vehicleId);
  const normal = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const orphansMatching = (text: string) => {
    const words = normal(text).split(/\s+/).filter(Boolean);
    return (unassigned ?? []).filter((v) => {
      const haystack = normal([v.plate, v.make, v.model, v.version, v.pendingOwner].filter(Boolean).join(" "));
      return words.every((word) => haystack.includes(word));
    });
  };
  const orphanName = (v: { make: string; model: string; version?: string; plate: string }) =>
    `${[v.make, v.model, v.version].filter(Boolean).join(" ")}${v.plate ? ` · ${v.plate}` : " · sin placa"}`;

  const resetForm = () => {
    setOrphanSearch("");
    setForm(EMPTY);
    setStep(1);
    setReasonDraft("");
    setClientSearch("");
    setNewClient(null);
    setActiveIdx(0);
  };

  // Al abrir se carga la orden a editar o se parte de cero (ajuste de estado durante el render)
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      if (orderToEdit) {
        setForm({
          ...EMPTY,
          clientId: orderToEdit.clientId,
          clientName: orderToEdit.clientName ?? "",
          vehicleId: orderToEdit.vehicleId ?? "",
          reasons: parseReasons(orderToEdit.symptoms ?? orderToEdit.issue),
          inspection: orderToEdit.inspection ?? "",
          mileage: orderToEdit.mileage?.toString() ?? "",
        });
        setStep(3);
      } else if (prefill) {
        resetForm();
        setForm({ ...EMPTY, clientId: prefill.clientId ?? "", clientName: prefill.clientName, vehicleId: prefill.vehicleId ?? "", mileage: prefill.mileage?.toString() ?? "", reasons: prefill.reasons ?? [] });
        // Sin cliente registrado se empieza por buscarlo con el nombre anotado
        if (!prefill.clientId) setClientSearch(prefill.clientName);
        setStep(!prefill.clientId ? 1 : !prefill.vehicleId ? 2 : 3);
      } else {
        resetForm();
      }
    }
  }

  useEffect(() => {
    queueMicrotask(() => setActiveIdx(0));
  }, [term]);

  // ── Validaciones ────────────────────────────────────────────────────────────
  const clientDone = Boolean(form.clientId);
  const vehicleDone = form.isNewVehicle
    ? Boolean(form.newVehicle.make.trim() && form.newVehicle.model.trim() && (!config.useIdentifier || form.newVehicle.plate.trim()))
    : Boolean(form.vehicleId);
  // Una cotización puede hacerse sin vehículo
  const vehicleOptional = isCotizacion;
  const canSubmit = clientDone && (vehicleDone || vehicleOptional) && (isCotizacion || isEdit || form.reasons.length > 0 || reasonDraft.trim() !== "");

  const selectedVehicle = vehicles?.find((v) => v._id === form.vehicleId) ?? orphan;
  const vehicleSummary = form.isNewVehicle
    ? `${form.newVehicle.make} ${form.newVehicle.model}`.trim() || `Nuevo ${asset}`
    : selectedVehicle
      ? `${selectedVehicle.make} ${selectedVehicle.model}${selectedVehicle.version ? ` ${selectedVehicle.version}` : ""}${selectedVehicle.plate ? ` · ${selectedVehicle.plate}` : ""}`
      : vehicleOptional ? "Sin vehículo" : undefined;

  const setVehicleField = (patch: Partial<NewVehicle>) => setForm((d) => ({ ...d, newVehicle: { ...d.newVehicle, ...patch } }));

  const selectClient = (client: { _id: Id<"clients">; name: string }) => {
    // Si ya se eligió un vehículo sin propietario, este cliente pasa a serlo
    setForm((d) => ({ ...d, clientId: client._id, clientName: client.name, vehicleId: orphan ? d.vehicleId : "", isNewVehicle: false, newVehicle: EMPTY_VEHICLE }));
    setClientSearch("");
    setNewClient(null);
    setStep(orphan ? 3 : 2);
  };

  const submitNewClient = async () => {
    if (!orgId || !newClient?.name.trim()) return;
    setCreatingClient(true);
    try {
      const id = await createClient({
        orgId,
        roles: ["Cliente"],
        name: newClient.name.trim(),
        email: newClient.email.trim() || undefined,
        phone: newClient.phone.trim() || undefined,
      });
      toastManager.add({ type: "success", title: "Cliente creado", description: newClient.name.trim() });
      selectClient({ _id: id, name: newClient.name.trim() });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo crear el cliente", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setCreatingClient(false);
    }
  };

  const addReason = () => {
    const text = reasonDraft.trim();
    if (!text) return;
    setForm((d) => ({ ...d, reasons: [...d.reasons, text] }));
    setReasonDraft("");
  };

  // ── Guardar ─────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (!orgId || !form.clientId) return;
    // Lo que quedó escrito en el campo de motivo cuenta como un motivo más
    const reasons = reasonDraft.trim() ? [...form.reasons, reasonDraft.trim()] : form.reasons;
    if (!isCotizacion && !isEdit && reasons.length === 0) {
      setStep(3);
      return toastManager.add({ type: "error", title: "Falta el motivo", description: "Detalla el motivo de ingreso." });
    }
    setSubmitting(true);
    let createdVehicleId: Id<"vehicles"> | null = null;
    try {
      let vehicleId: Id<"vehicles"> | undefined = form.vehicleId || undefined;
      if (form.isNewVehicle) {
        const v = form.newVehicle;
        createdVehicleId = await createVehicle({
          orgId,
          clientId: form.clientId,
          plate: config.useIdentifier && v.plate ? v.plate : "S/N",
          make: v.make.trim(),
          model: v.model.trim(),
          version: v.version.trim() || undefined,
          year: config.useYear && v.year ? parseInt(v.year) : undefined,
          color: config.useColor && v.color ? v.color : undefined,
          vin: config.useVIN && v.vin ? v.vin : undefined,
          serialNumber: config.useSerial && v.serialNumber ? v.serialNumber : undefined,
          engineSize: config.useEngineSize && v.engineSize ? v.engineSize : undefined,
          tireSize: config.useTireSize && v.tireSize ? v.tireSize : undefined,
        });
        vehicleId = createdVehicleId;
      }
      const mileage = form.mileage ? parseInt(form.mileage) : undefined;
      const symptoms = joinReasons(reasons);

      if (orderToEdit) {
        if (!vehicleId && !isCotizacion) throw new Error("Selecciona un vehículo.");
        await updateOrderDetails({
          id: orderToEdit._id,
          clientId: form.clientId,
          vehicleId,
          // Los de una orden se gestionan en la pestaña Ingreso y aquí se conservan; la cotización los edita aquí
          symptoms: isCotizacion ? symptoms : (orderToEdit.symptoms ?? orderToEdit.issue ?? ""),
          inspection: form.inspection,
          mileage,
        });
        toastManager.add({ type: "success", title: isCotizacion ? "Cotización actualizada" : "Orden actualizada", description: "Los detalles han sido guardados." });
      } else if (isCotizacion) {
        await createCotizacion({ orgId, clientId: form.clientId, vehicleId, symptoms, inspection: form.inspection, mileage });
        toastManager.add({ type: "success", title: "Cotización creada", description: "Puedes agregar ítems y luego imprimir o convertir a ODT." });
      } else {
        if (!vehicleId) throw new Error("Selecciona un vehículo.");
        const orderId = await createOrder({
          orgId,
          clientId: form.clientId,
          vehicleId,
          symptoms,
          inspection: form.inspection,
          mileage,
          assignedWorkerId: form.assignedWorkerId,
          estimatedDeliveryDate: form.estimatedDeliveryDate,
          appointmentId: prefill?.appointmentId,
        });
        setCreatedId(orderId);
      }
      setOpen(false);
      setTimeout(resetForm, 400);
    } catch (error) {
      // Si el vehículo se creó pero la orden no, no se deja un vehículo suelto
      if (createdVehicleId) await removeVehicle({ id: createdVehicleId }).catch(() => undefined);
      toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Ocurrió un error al guardar la orden.") });
    } finally {
      setSubmitting(false);
    }
  };

  const title = isEdit ? (isCotizacion ? "Editar cotización" : "Editar orden") : isCotizacion ? "Nueva cotización" : "Nueva orden de trabajo";
  const submitLabel = submitting ? "Guardando..." : isEdit ? "Guardar cambios" : isCotizacion ? "Crear cotización" : "Crear orden →";

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = matches[activeIdx];
      if (pick) selectClient(pick);
      else if (results !== undefined && clientSearch.trim()) setNewClient({ name: clientSearch.trim(), phone: "", email: "" });
    }
  };

  return (
    <>
    <Dialog open={createdId !== null} onOpenChange={(next) => { if (!next) setCreatedId(null); }}>
      <DialogPopup className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Orden creada</DialogTitle>
          <DialogDescription>Imprime el ticket de ingreso para el cliente. También está en la pestaña «Ingreso» de la orden.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" />}>Cerrar</DialogClose>
          {createdId && (
            <div>
              <PrintTemplateButton kind="ingreso" id={createdId} label="Imprimir ticket" variant="default" />
            </div>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
    <Drawer position="right" open={open} onOpenChange={(next) => { setOpen(next); if (!next) setTimeout(resetForm, 400); }}>
      {externalOpen === undefined && trigger !== null && (
        <DrawerTrigger render={trigger ?? <Button />}>
          {trigger ? undefined : (
            <>
              <PlusIcon className="mr-1.5 h-4 w-4" />
              Nueva Orden
            </>
          )}
        </DrawerTrigger>
      )}

      <DrawerPopup variant="straight" className="w-full sm:max-w-3xl">
        <DrawerHeader className="px-6 pb-3 pt-4">
          <div className="flex items-center justify-between gap-3">
            <DrawerTitle className="text-lg">{title}</DrawerTitle>
            <DrawerClose render={<Button type="button" variant="ghost" size="icon" aria-label="Cerrar panel" className="text-muted-foreground" />}>
              <CloseIcon className="size-5" />
            </DrawerClose>
          </div>
        </DrawerHeader>

        <DrawerPanel className="space-y-3 !pt-2">
          {/* 1 · Cliente */}
          <Section
            n={1}
            title="Cliente"
            done={clientDone}
            open={step === 1}
            summary={form.clientName}
            onEdit={() => setStep(1)}
          >
            {orphan && !form.clientId && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-warning/32 bg-warning/4 px-3 py-2 text-sm">
                <p>
                  <strong>{orphanName(orphan)}</strong> no tiene propietario. Elígelo o créalo.
                </p>
                <Button type="button" variant="ghost" size="xs" onClick={() => { setForm((d) => ({ ...d, vehicleId: "" })); setClientSearch(""); }}>
                  Quitar
                </Button>
              </div>
            )}
            {newClient ? (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field className="sm:col-span-2">
                    <FieldLabel>Nombre</FieldLabel>
                    <Input autoFocus value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} placeholder="Juan Pérez" />
                  </Field>
                  <Field>
                    <FieldLabel>Teléfono</FieldLabel>
                    <Input value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} placeholder="099 000 0000" />
                  </Field>
                  <Field>
                    <FieldLabel>Email (opcional)</FieldLabel>
                    <Input
                      type="email"
                      value={newClient.email}
                      onChange={(e) => setNewClient({ ...newClient, email: e.target.value })}
                      placeholder="juan@email.com"
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitNewClient(); } }}
                    />
                  </Field>
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setNewClient(null)}>Cancelar</Button>
                  <Button type="button" size="sm" disabled={creatingClient || !newClient.name.trim()} onClick={submitNewClient}>
                    {creatingClient ? "Guardando..." : "Guardar y continuar"}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <SearchIcon className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    ref={searchRef}
                    autoFocus
                    className="pl-9"
                    placeholder="Buscar por nombre, cédula o teléfono"
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    onKeyDown={onSearchKey}
                  />
                </div>

                {term !== "" && results === undefined && <p className="px-1 py-2 text-sm text-muted-foreground">Buscando...</p>}

                {matches.length > 0 && (
                  <div className="max-h-64 space-y-1 overflow-y-auto" role="listbox">
                    {matches.map((client, i) => (
                      <button
                        key={client._id}
                        type="button"
                        role="option"
                        aria-selected={i === activeIdx}
                        onClick={() => selectClient(client)}
                        onMouseEnter={() => setActiveIdx(i)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors",
                          i === activeIdx ? "border-primary bg-primary/5" : "hover:bg-muted/40",
                        )}
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-muted-foreground">
                          {client.name[0]?.toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{client.name}</span>
                          {(client.phone || client.documentId) && (
                            <span className="block truncate text-xs text-muted-foreground">{[client.phone, client.documentId].filter(Boolean).join(" · ")}</span>
                          )}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {!orphan && term !== "" && orphansMatching(term).length > 0 && (
                  <div className="space-y-1">
                    <p className="px-1 text-xs font-medium text-muted-foreground">{config.assetLabelPlural} sin propietario</p>
                    {orphansMatching(term).slice(0, 5).map((v) => (
                      <button
                        key={v._id}
                        type="button"
                        onClick={() => {
                          setForm((d) => ({ ...d, vehicleId: v._id, isNewVehicle: false, mileage: v.mileage?.toString() ?? d.mileage }));
                          setClientSearch(v.pendingOwner ?? "");
                        }}
                        className="flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted/40"
                      >
                        <config.AssetIcon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{orphanName(v)}</span>
                          {v.pendingOwner && <span className="block truncate text-xs text-muted-foreground">En el archivo: {v.pendingOwner}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Crear solo se ofrece cuando la búsqueda no encontró a nadie */}
                {term !== "" && results !== undefined && matches.length === 0 && (
                  <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-3 py-5 text-center">
                    <p className="text-sm text-muted-foreground">No hay clientes con «{term}».</p>
                    <Button type="button" size="sm" className="gap-1.5" onClick={() => setNewClient({ name: clientSearch.trim(), phone: "", email: "" })}>
                      <UserPlusIcon className="size-4" />
                      Crear cliente
                    </Button>
                  </div>
                )}
              </div>
            )}
          </Section>

          {/* 2 · Vehículo */}
          <Section
            n={2}
            title={config.assetLabel}
            done={vehicleDone && clientDone}
            open={step === 2 && clientDone}
            locked={!clientDone}
            hint={orphan ? undefined : "Elige un cliente primero"}
            summary={vehicleSummary}
            onEdit={() => setStep(2)}
          >
            <div className="space-y-2">
              {(vehicles ?? []).map((v) => {
                const selected = !form.isNewVehicle && form.vehicleId === v._id;
                return (
                  <button
                    key={v._id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setForm((d) => ({ ...d, vehicleId: v._id, isNewVehicle: false, mileage: v.mileage?.toString() ?? d.mileage }));
                      setStep(3);
                    }}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                      selected ? "border-primary bg-primary/5" : "hover:bg-muted/40",
                    )}
                  >
                    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                      <config.AssetIcon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {v.make} {v.model}{v.version ? ` ${v.version}` : ""}{v.year ? ` · ${v.year}` : ""}
                      </span>
                      <span className="block font-mono text-xs uppercase tracking-widest text-muted-foreground">{v.plate}</span>
                    </span>
                    {v.mileage !== undefined && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{v.mileage.toLocaleString("en-US")} km</span>}
                  </button>
                );
              })}

              {!form.isNewVehicle && (unassigned?.length ?? 0) > 0 && (
                <div className="space-y-1.5 border-t pt-2">
                  <p className="px-1 text-xs font-medium text-muted-foreground">Sin propietario: al elegir uno queda a nombre de {form.clientName}</p>
                  {(unassigned?.length ?? 0) > 4 && (
                    <Input placeholder={`Buscar por ${config.identifierLabel.toLowerCase()}, marca o nombre`} value={orphanSearch} onChange={(e) => setOrphanSearch(e.target.value)} />
                  )}
                  {/* Primero los que en el archivo venían con el nombre de este cliente */}
                  {orphansMatching(orphanSearch)
                    .sort((a, b) => Number(normal(b.pendingOwner ?? "") === normal(form.clientName)) - Number(normal(a.pendingOwner ?? "") === normal(form.clientName)))
                    .slice(0, 4)
                    .map((v) => (
                      <button
                        key={v._id}
                        type="button"
                        aria-pressed={form.vehicleId === v._id}
                        onClick={() => {
                          setForm((d) => ({ ...d, vehicleId: v._id, isNewVehicle: false, mileage: v.mileage?.toString() ?? d.mileage }));
                          setStep(3);
                        }}
                        className={cn("block w-full rounded-lg border border-dashed px-3 py-2 text-left text-sm transition-colors", form.vehicleId === v._id ? "border-primary bg-primary/5" : "hover:bg-muted/40")}
                      >
                        <span className="block truncate font-medium">{orphanName(v)}</span>
                        {v.pendingOwner && <span className="block truncate text-xs text-muted-foreground">En el archivo: {v.pendingOwner}</span>}
                      </button>
                    ))}
                </div>
              )}

              {vehicles !== undefined && vehicles.length === 0 && !form.isNewVehicle && (
                <p className="px-1 text-sm text-muted-foreground">Este cliente no tiene {config.assetLabelPlural.toLowerCase()} registrados.</p>
              )}

              {!form.isNewVehicle ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setForm((d) => ({ ...d, isNewVehicle: true, vehicleId: "" }))}
                >
                  <PlusIcon className="size-4" /> Registrar {asset} nuevo
                </Button>
              ) : (
                <div className="space-y-4 rounded-lg border bg-muted/30 p-3">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold">Nuevo {asset}</p>
                    {(vehicles?.length ?? 0) > 0 && (
                      <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setForm((d) => ({ ...d, isNewVehicle: false, newVehicle: EMPTY_VEHICLE }))}>
                        Elegir uno existente
                      </Button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field>
                      <FieldLabel>Marca</FieldLabel>
                      <Input autoFocus placeholder="Toyota" value={form.newVehicle.make} onChange={(e) => setVehicleField({ make: e.target.value })} />
                    </Field>
                    <Field>
                      <FieldLabel>Modelo</FieldLabel>
                      <Input placeholder="Corolla" value={form.newVehicle.model} onChange={(e) => setVehicleField({ model: e.target.value })} />
                    </Field>
                    <Field>
                      <FieldLabel>Versión (opcional)</FieldLabel>
                      <Input placeholder="XLi, Sport, 4x4" value={form.newVehicle.version} onChange={(e) => setVehicleField({ version: e.target.value })} />
                    </Field>
                    {config.useIdentifier && (
                      <Field>
                        <FieldLabel>{config.identifierLabel}</FieldLabel>
                        <Input placeholder="ABC-123" value={form.newVehicle.plate} onChange={(e) => setVehicleField({ plate: e.target.value.toUpperCase() })} />
                      </Field>
                    )}
                    {config.useYear && (
                      <Field>
                        <FieldLabel>Año (opcional)</FieldLabel>
                        <Input type="number" placeholder="2022" value={form.newVehicle.year} onChange={(e) => setVehicleField({ year: e.target.value })} />
                      </Field>
                    )}
                    {config.useVIN && (
                      <Field>
                        <FieldLabel>VIN (opcional)</FieldLabel>
                        <Input maxLength={17} className="font-mono tracking-widest" value={form.newVehicle.vin} onChange={(e) => setVehicleField({ vin: e.target.value.toUpperCase() })} />
                      </Field>
                    )}
                    {config.useSerial && (
                      <Field>
                        <FieldLabel>Nº de serie</FieldLabel>
                        <Input className="font-mono tracking-widest" value={form.newVehicle.serialNumber} onChange={(e) => setVehicleField({ serialNumber: e.target.value.toUpperCase() })} />
                      </Field>
                    )}
                    {config.useEngineSize && (
                      <Field>
                        <FieldLabel>Cilindrada / motor</FieldLabel>
                        <Input value={form.newVehicle.engineSize} onChange={(e) => setVehicleField({ engineSize: e.target.value })} />
                      </Field>
                    )}
                    {config.useTireSize && (
                      <Field>
                        <FieldLabel>Talla de neumático</FieldLabel>
                        <Input value={form.newVehicle.tireSize} onChange={(e) => setVehicleField({ tireSize: e.target.value })} />
                      </Field>
                    )}
                  </div>
                  {config.useColor && (
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Color (opcional)</p>
                      <div className="flex flex-wrap gap-1.5">
                        {COLORS.map(({ label, hex, border }) => {
                          const selected = form.newVehicle.color === label;
                          return (
                            <button
                              key={label}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setVehicleField({ color: selected ? "" : label })}
                              className={cn(
                                "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                                selected ? "border-primary bg-primary/5 ring-2 ring-primary/20" : "bg-background hover:border-primary/40",
                              )}
                            >
                              <span className={cn("size-3.5 shrink-0 rounded-full", border && "border")} style={{ backgroundColor: hex }} />
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="flex justify-end">
                    <Button type="button" size="sm" disabled={!vehicleDone} onClick={() => setStep(3)}>
                      Continuar
                    </Button>
                  </div>
                </div>
              )}

              {vehicleOptional && !form.isNewVehicle && (
                <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => { setForm((d) => ({ ...d, vehicleId: "" })); setStep(3); }}>
                  Continuar sin {asset}
                </Button>
              )}
            </div>
          </Section>

          {/* 3 · Ingreso */}
          <Section
            n={3}
            title="Ingreso"
            done={false}
            open={step === 3 && clientDone && (vehicleDone || vehicleOptional)}
            locked={!clientDone || !(vehicleDone || vehicleOptional)}
            hint={clientDone ? `Elige ${isCotizacion ? "un" : "el"} ${asset} para continuar` : "Completa los pasos anteriores"}
            onEdit={() => setStep(3)}
          >
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              <Field>
                <FieldLabel>Kilometraje</FieldLabel>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  placeholder="Ej. 50000"
                  value={form.mileage}
                  onChange={(e) => setForm((d) => ({ ...d, mileage: e.target.value }))}
                />
              </Field>
            </div>

            {(!isEdit || isCotizacion) && (
              <div className="space-y-2">
                <p className="text-sm font-medium">
                  Motivos de ingreso {!isCotizacion && <span className="font-normal text-muted-foreground">(al menos uno)</span>}
                </p>
                {form.reasons.length > 0 && (
                  <ul className="space-y-1.5">
                    {form.reasons.map((reason, index) => (
                      <li key={`${index}-${reason}`} className="flex items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                        <Checkbox checked={false} disabled aria-hidden="true" />
                        <span className="min-w-0 flex-1 leading-snug">{reason}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Quitar motivo: ${reason}`}
                          className="text-muted-foreground"
                          onClick={() => setForm((d) => ({ ...d, reasons: d.reasons.filter((_, i) => i !== index) }))}
                        >
                          <CloseIcon className="size-3.5" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex gap-2">
                  <Input
                    placeholder={`¿Por qué ingresa el ${asset}? Ej. Ruido al frenar, cambio de aceite`}
                    value={reasonDraft}
                    onChange={(e) => setReasonDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addReason(); } }}
                  />
                  <Button type="button" variant="outline" disabled={!reasonDraft.trim()} onClick={addReason}>
                    Añadir
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">Enter añade el motivo. Puedes registrar varios.</p>
              </div>
            )}

            <Field>
              <FieldLabel>Inspección inicial (opcional)</FieldLabel>
              <Textarea
                rows={3}
                value={form.inspection}
                onChange={(e) => setForm((d) => ({ ...d, inspection: e.target.value }))}
                placeholder="Rayones, nivel de gasolina, estado general..."
                className="[&_textarea]:resize-none"
              />
            </Field>

            {!isEdit && !isCotizacion && orgId && (
              <div className="space-y-2 border-t pt-4">
                <p className="text-sm font-medium">
                  Asignación <span className="font-normal text-muted-foreground">(opcional)</span>
                </p>
                <AssignmentFields
                  orgId={orgId}
                  assignedWorkerId={form.assignedWorkerId}
                  estimatedDeliveryDate={form.estimatedDeliveryDate}
                  onChange={(patch) =>
                    setForm((d) => ({
                      ...d,
                      ...(patch.assignedWorkerId !== undefined && { assignedWorkerId: patch.assignedWorkerId ?? undefined }),
                      ...(patch.estimatedDeliveryDate !== undefined && { estimatedDeliveryDate: patch.estimatedDeliveryDate ?? undefined }),
                    }))
                  }
                />
              </div>
            )}
          </Section>

          {/* Resumen en vivo: se actualiza con cada campo */}
          <aside aria-label="Resumen" className="rounded-xl border bg-muted/30 px-4 py-2">
            <h3 className="py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Resumen</h3>
            <dl className="divide-y divide-border">
              <SummaryRow label="Cliente" value={form.clientName || undefined} missing />
              <SummaryRow label={config.assetLabel} value={vehicleDone ? vehicleSummary : vehicleOptional ? vehicleSummary : undefined} missing={!vehicleOptional} />
              <SummaryRow label="Kilometraje" value={form.mileage ? `${Number(form.mileage).toLocaleString("en-US")} km` : undefined} />
              {(!isEdit || isCotizacion) && (
                <SummaryRow
                  label="Motivos"
                  value={
                    form.reasons.length > 0 || reasonDraft.trim()
                      ? [...form.reasons, reasonDraft.trim()].filter(Boolean).join(" · ")
                      : undefined
                  }
                  missing={!isCotizacion}
                />
              )}
              {!isEdit && !isCotizacion && (
                <SummaryRow
                  label="Entrega"
                  value={form.estimatedDeliveryDate ? formatDelivery(form.estimatedDeliveryDate) : undefined}
                />
              )}
            </dl>
          </aside>
        </DrawerPanel>

        <DrawerFooter className="border-t py-3">
          <div className="flex w-full items-center justify-between gap-3">
            <p className="min-w-0 truncate text-xs text-muted-foreground">{canSubmit ? "Listo para guardar" : "Completa lo que falta en el resumen"}</p>
            <div className="flex items-center gap-2">
              <DrawerClose render={<Button type="button" variant="ghost" />}>Cancelar</DrawerClose>
              <Button type="button" disabled={submitting || !canSubmit} onClick={handleSubmit}>
                {submitLabel}
              </Button>
            </div>
          </div>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
    </>
  );
}
