"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import type { FunctionReturnType } from "convex/server";
import { usePeople } from "@/hooks/use-people";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { PlusIcon, CloseIcon } from "@/components/icons";
import { ClienteForm } from "@/components/clientes/cliente-form";
import { VehiculoForm } from "@/components/vehiculos/vehiculo-form";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Drawer, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchSelect } from "@/components/ui/search-select";
import { SelectField } from "@/components/ui/select-field";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";
import { useOrg } from "@/components/providers/org-provider";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { StockText } from "@/components/inventario/stock-text";
import { useDebounce } from "@/hooks/use-debounce";
import { useStableQuery, useHeavyQuery } from "@/hooks/use-stable-query";

const COLUMN = "mx-auto w-full max-w-4xl";

type Line = FunctionReturnType<typeof api.legacyMigration.prepare>["lines"][number];
type Option = { id: string; name: string; stock?: number; min?: number };
type Choice = { action: "use" | "create" | "free" | "skip"; target?: Option; deduct: boolean };

const STEPS = ["Cliente y vehículo", "Repuestos", "Servicios", "Revisar"];

const STATUSES = [
  { value: "Pendiente", label: "Recepción" },
  { value: "En Progreso", label: "En reparación" },
  { value: "Listo", label: "Terminado" },
  { value: "Entregado", label: "Entregado" },
  { value: "Completada", label: "Completada (cerrada)" },
] as const;
type Status = (typeof STATUSES)[number]["value"];

function initialChoice(line: Line): Choice {
  return line.match ? { action: "use", target: line.match, deduct: false } : { action: "free", deduct: false };
}

/** Con qué se enlaza una línea: la propuesta, otro del catálogo, uno nuevo o ninguno. */
function MatchLine({ line, choice, onChange }: { line: Line; choice: Choice; onChange: (choice: Choice) => void }) {
  const { orgId } = useOrg();
  const [searching, setSearching] = useState(false);
  const [term, setTerm] = useState("");
  const debounced = useDebounce(term);
  const active = searching && orgId && debounced.trim();
  const [deepTerm, setDeepTerm] = useState("");
  const products = useHeavyQuery(api.inventory.searchForOrder, active && line.kind === "part" ? { orgId, term: debounced, limit: 8, deep: deepTerm === debounced } : "skip");
  const services = useStableQuery(api.services.searchActive, active && line.kind === "service" ? { orgId, term: debounced, limit: 8 } : "skip");
  const found: Option[] = !term.trim()
    ? line.suggestions
    : line.kind === "part"
      ? (products?.items ?? []).map((p) => ({ id: p._id, name: p.name, stock: p.quantity, min: p.minQuantity }))
      : (services?.items ?? []).map((s) => ({ id: s._id, name: s.name }));
  const similar: Option[] =
    line.kind === "part" && term.trim() && found.length === 0 ? (products?.suggestions ?? []).map((p) => ({ id: p._id, name: p.name, stock: p.quantity, min: p.minQuantity })) : [];
  const skipped = choice.action === "skip";
  const catalog = line.kind === "part" ? "almacén" : "servicios";

  const pick = (next: Choice) => {
    onChange(next);
    setSearching(false);
    setTerm("");
  };

  return (
    <li className="space-y-2 py-3">
      <div className="flex items-start justify-between gap-3 text-sm">
        <span className={skipped ? "min-w-0 text-muted-foreground line-through" : "min-w-0 font-medium"}>{line.name}</span>
        <span className="shrink-0 tabular-nums text-muted-foreground">{line.quantity} {line.unit} · {money.format(line.gross)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <span className="min-w-0">
          {choice.action === "use" && <>→ {choice.target?.name}{choice.target?.stock !== undefined && <span className="text-muted-foreground"> · stock {choice.target.stock}</span>}</>}
          {choice.action === "create" && `→ Se creará en ${catalog}`}
          {choice.action === "free" && <span className="text-muted-foreground">→ Ítem manual, sin vincular</span>}
          {skipped && <span className="text-muted-foreground">No se incluye</span>}
        </span>
        <Button type="button" variant="outline" size="xs" aria-expanded={searching} onClick={() => setSearching(!searching)}>Cambiar</Button>
        {line.kind === "part" && choice.action === "use" && (
          <label className="ml-auto flex cursor-pointer items-center gap-2">
            <Checkbox checked={choice.deduct} onCheckedChange={(value) => onChange({ ...choice, deduct: value === true })} />
            Descontar stock
          </label>
        )}
      </div>
      {searching && (
        <div className="space-y-2 rounded-lg border p-2">
          <Input type="search" autoFocus aria-label={`Buscar en ${catalog}`} placeholder={`Buscar en ${catalog}...`} value={term} onChange={(e) => setTerm(e.target.value)} />
          {found.length === 0 && (
            <p className="px-2 text-sm text-muted-foreground">{similar.length ? "Sin coincidencias. Quizás buscabas:" : term.trim() ? "Sin coincidencias." : "No hay nada parecido."}</p>
          )}
          <ul>
            {[...found, ...similar].map((option) => (
              <li key={option.id}>
                <button type="button" className="flex w-full justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted" onClick={() => pick({ action: "use", target: option, deduct: choice.deduct })}>
                  <span className="min-w-0 truncate">{option.name}</span>
                  {option.stock !== undefined && <StockText className="shrink-0" quantity={option.stock} minQuantity={option.min} />}
                </button>
              </li>
            ))}
          </ul>
          {line.kind === "part" && term.trim() && products?.partial && (
            <Button type="button" variant="ghost" size="xs" className="w-full text-muted-foreground" onClick={() => setDeepTerm(debounced)}>
              Buscar en todo el catálogo
            </Button>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="ghost" size="xs" onClick={() => pick({ action: "create", deduct: false })}><PlusIcon className="size-3.5" /> Crear nuevo</Button>
            <Button type="button" variant="ghost" size="xs" onClick={() => pick({ action: "free", deduct: false })}>Línea libre</Button>
            <Button type="button" variant="ghost" size="xs" onClick={() => pick({ action: "skip", deduct: false })}><CloseIcon className="size-3.5" /> No incluir</Button>
          </div>
        </div>
      )}
    </li>
  );
}

function Wizard({ order, onDone }: { order: Doc<"legacy_orders">; onDone: () => void }) {
  const { orgId } = useOrg();
  const asset = useAssetConfig();
  const data = useQuery(api.legacyMigration.prepare, { id: order._id });
  const clients = usePeople(orgId);
  const vehicles = useQuery(api.vehicles.get, orgId ? { orgId } : "skip");
  const migrate = useMutation(api.legacyMigration.migrate);
  const [step, setStep] = useState(0);
  const [clientId, setClientId] = useState<string>(order.clientId ?? "");
  const [vehicleId, setVehicleId] = useState<string>(order.vehicleId ?? "");
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [status, setStatus] = useState<Status>("Completada");
  // Sin tocarlo: cobrada si queda cerrada, pendiente si todavía está en el taller
  const [collectedChoice, setCollected] = useState<boolean | null>(null);
  const collected = collectedChoice ?? status === "Completada";
  const statusLabel = STATUSES.find((option) => option.value === status)!.label;
  const [saving, setSaving] = useState(false);

  if (!data || !clients || !vehicles) return <DrawerPanel className={COLUMN}><Skeleton className="h-40 w-full" /></DrawerPanel>;

  const choiceFor = (line: Line) => choices[line.index] ?? initialChoice(line);
  const set = (index: number, choice: Choice) => setChoices((current) => ({ ...current, [index]: choice }));
  const parts = data.lines.filter((line) => line.kind === "part");
  const lines = step === 1 ? parts : data.lines.filter((line) => line.kind === "service");
  const included = data.lines.filter((line) => choiceFor(line).action !== "skip");
  const total = money.withTax(money.sum(included.map((line) => line.net)), data.taxRate).total;
  const deducted = parts.filter((line) => choiceFor(line).action === "use" && choiceFor(line).deduct).length;
  const creating = included.filter((line) => choiceFor(line).action === "create").length;
  const linkable = parts.filter((line) => choiceFor(line).action === "use");
  const allDeduct = linkable.length > 0 && linkable.every((line) => choiceFor(line).deduct);
  const ready = step !== 0 || Boolean(clientId && vehicleId);

  const save = async () => {
    setSaving(true);
    try {
      const result = await migrate({
        id: order._id,
        clientId: clientId as Id<"clients">,
        vehicleId: vehicleId as Id<"vehicles">,
        status,
        collected,
        lines: data.lines.map((line) => {
          const choice = choiceFor(line);
          return { index: line.index, action: choice.action, targetId: choice.target?.id, deduct: choice.deduct };
        }),
      });
      toastManager.add({ type: "success", title: `Creada la orden #${result.number}`, description: status === "Completada" ? "Disponible en Historial → Actuales." : `Disponible en Órdenes → «${statusLabel}».` });
      onDone();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo convertir", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DrawerPanel className={`${COLUMN} space-y-4`}>
        <p className="text-sm text-muted-foreground">Paso {step + 1} de {STEPS.length} · <span className="font-medium text-foreground">{STEPS[step]}</span></p>

        {step === 0 && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">En la orden antigua: {[order.customerName, order.vehicleName, order.plate].filter(Boolean).join(" · ")}</p>
            <div className="space-y-1.5">
              <Label htmlFor="migrar-cliente">Cliente</Label>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <SearchSelect id="migrar-cliente" value={clientId} onChange={setClientId} options={clients.map((c) => ({ value: c._id, label: [c.name, c.documentId].filter(Boolean).join(" · ") }))} placeholder="Buscar cliente..." />
                </div>
                <ClienteForm fixedType="Cliente" onCreated={setClientId} defaults={{ name: order.customerName }} trigger={<Button type="button" variant="outline">Crear</Button>} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="migrar-vehiculo">{asset.assetLabel}</Label>
              <div className="flex gap-2">
                <div className="min-w-0 flex-1">
                  <SearchSelect id="migrar-vehiculo" value={vehicleId} onChange={setVehicleId} options={vehicles.map((v) => ({ value: v._id, label: [v.plate || "Sin placa", v.make, v.model].filter(Boolean).join(" · ") }))} placeholder="Buscar por placa o modelo..." />
                </div>
                <VehiculoForm onCreated={setVehicleId} trigger={<Button type="button" variant="outline">Crear</Button>} />
              </div>
            </div>
          </div>
        )}

        {(step === 1 || step === 2) && (
          <>
            {step === 1 && linkable.length > 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={allDeduct} onCheckedChange={(value) => setChoices((current) => ({ ...current, ...Object.fromEntries(linkable.map((line) => [line.index, { ...choiceFor(line), deduct: value === true }])) }))} />
                Descontar del inventario todos los repuestos vinculados
              </label>
            )}
            {lines.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Esta orden no tiene {step === 1 ? "repuestos" : "servicios"}.</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {lines.map((line) => <MatchLine key={line.index} line={line} choice={choiceFor(line)} onChange={(choice) => set(line.index, choice)} />)}
              </ul>
            )}
          </>
        )}

        {step === 3 && (
          <div className="space-y-4 text-sm">
            <div className="space-y-1.5">
              <Label>Estado de la orden nueva</Label>
              <SelectField label="Estado de la orden nueva" value={status} options={[...STATUSES]} onChange={setStatus} />
              {deducted > 0 && (
                <p className="text-muted-foreground">{status === "Pendiente" ? "El stock se descuenta al iniciar la reparación." : "El stock se descuenta al crearla."}</p>
              )}
            </div>
            <dl className="space-y-1 rounded-lg border p-3 tabular-nums">
              {[
                ["Líneas", `${included.length} de ${data.lines.length}`],
                ["Se crean en el catálogo", String(creating)],
                ["Repuestos que descuentan stock", String(deducted)],
                ["Total anterior", money.format(data.legacyTotal)],
                ["Total de la orden nueva (con IVA)", money.format(total)],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
            <label className="flex cursor-pointer items-start gap-2">
              <Checkbox checked={collected} onCheckedChange={(value) => setCollected(value === true)} />
              <span>Ya está cobrada<span className="block text-muted-foreground">{collected ? "Queda sin saldo y no mueve caja ni bancos." : "El total queda como saldo pendiente, para cobrarlo aquí."}</span></span>
            </label>
            <p className="text-muted-foreground">Conserva la fecha de ingreso de la orden antigua.</p>
          </div>
        )}
      </DrawerPanel>
      <DrawerFooter className="shrink-0">
        {step > 0 && <Button type="button" variant="outline" onClick={() => setStep(step - 1)}>Atrás</Button>}
        {step < STEPS.length - 1 ? (
          <Button type="button" disabled={!ready} onClick={() => setStep(step + 1)}>Continuar</Button>
        ) : (
          <Button type="button" disabled={saving || included.length === 0} onClick={save}>{saving ? "Creando..." : "Crear orden"}</Button>
        )}
      </DrawerFooter>
    </>
  );
}

/** Va fuera del detalle de la orden histórica, que se oculta mientras esto está abierto. */
export function LegacyMigrateDrawer({ order, open, onClose, onDone }: { order: Doc<"legacy_orders">; open: boolean; onClose: () => void; onDone: () => void }) {
  return (
    <Drawer position="bottom" open={open} onOpenChange={(next) => !next && onClose()} disablePointerDismissal>
      {/* Alto fijo: el panel no salta al pasar de un paso a otro */}
      <DrawerPopup showCloseButton className="h-[92dvh]">
        <DrawerHeader className={`${COLUMN} shrink-0`}>
          <DrawerTitle>Convertir {order.number}</DrawerTitle>
        </DrawerHeader>
        <Wizard key={order._id} order={order} onDone={onDone} />
      </DrawerPopup>
    </Drawer>
  );
}
