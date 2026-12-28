"use client";

import { bankOption } from "@/components/finanzas/bank-option";
import { formatDay } from "@/lib/format-day";
import { DateField } from "@/components/ui/date-field";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { format } from "date-fns";
import { MoneyInput } from "@/components/finanzas/money-input";
import { useOrg } from "@/components/providers/org-provider";
import { usePeople } from "@/hooks/use-people";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerDescription, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/ui/select-field";
import { Textarea } from "@/components/ui/textarea";
import { toastManager } from "@/components/ui/toast";

export type MovementMode = "Egreso" | "Ingreso" | "Depósito" | "Entre cuentas" | "Anticipo" | "Liquidación";

const HELP: Record<MovementMode, string> = {
  Egreso: "Sale dinero.",
  Ingreso: "Entra efectivo a la caja.",
  "Depósito": "Entra dinero a una cuenta bancaria.",
  "Entre cuentas": "Pasa dinero de una cuenta a otra.",
  Anticipo: "Adelanto de sueldo a un trabajador.",
  "Liquidación": "La red de cobro deposita en el banco.",
};
const MANAGER_MODES: MovementMode[] = ["Anticipo", "Liquidación"];
const CASH = "caja";
const day = (at: number) => new Date(at).toLocaleDateString("es-EC", { day: "2-digit", month: "2-digit" });

/** Hoy conserva la hora; otra fecha queda a mediodía para no cambiar de día. */
const timestampFor = (date: string) => (date === format(new Date(), "yyyy-MM-dd") ? Date.now() : new Date(`${date}T12:00:00`).getTime());

type Props = {
  /** En Caja todo es efectivo; en Bancos, cuentas. */
  scope: "caja" | "banco";
  cashOpen: boolean;
  open: boolean;
  onClose: () => void;
};

/**
 * El cajón está siempre montado para que anime; el formulario vive dentro del panel, que se desmonta al
 * cerrar, así cada movimiento empieza vacío.
 */
export function MovementDrawer({ open, onClose, ...form }: Props) {
  return (
    <Drawer position="right" open={open} onOpenChange={(next) => !next && onClose()}>
      <DrawerPopup variant="inset">
        <MovementForm {...form} onClose={onClose} />
      </DrawerPopup>
    </Drawer>
  );
}

function MovementForm({ scope, cashOpen, onClose }: Omit<Props, "open">) {
  const { orgId, isManager } = useOrg();
  const modes: MovementMode[] = (scope === "caja" ? ["Egreso", "Ingreso", "Anticipo"] : ["Depósito", "Egreso", "Entre cuentas", "Anticipo", "Liquidación"] as MovementMode[])
    .filter((mode) => isManager || !MANAGER_MODES.includes(mode as MovementMode)) as MovementMode[];
  const [mode, setMode] = useState<MovementMode>(modes[0]);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [bankId, setBankId] = useState("");
  const [toBankId, setToBankId] = useState("");
  const [workerId, setWorkerId] = useState("");
  const [networkId, setNetworkId] = useState("");
  const [depositFrom, setDepositFrom] = useState(isManager ? CASH : "otro");
  const [cajas, setCajas] = useState<Id<"cash_sessions">[]>([]);
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [saving, setSaving] = useState(false);

  const banks = useQuery(api.banks.get, orgId && scope === "banco" ? { orgId } : "skip");
  const networks = useQuery(api.payment_networks.get, orgId && scope === "banco" ? { orgId } : "skip");
  const workers = usePeople(mode === "Anticipo" && orgId, { role: "Trabajador" }) as { _id: string; name: string; employmentStatus?: string }[] | undefined;
  const pending = useQuery(api.cashSessions.pendingDeposit, orgId && isManager && scope === "banco" && mode === "Depósito" && depositFrom === CASH ? { orgId } : "skip");
  const createTransaction = useMutation(api.finances.createTransaction);
  const createTransfer = useMutation(api.finances.createTransfer);
  const liquidate = useMutation(api.finances.liquidatePaymentNetwork);

  const bankOptions = (placeholder: string) => [
    { value: "", label: placeholder },
    ...(banks ?? []).filter((bank) => bank.status === "Activo").map(bankOption),
  ];
  const balance = (networks ?? []).find((network) => network._id === networkId)?.currentBalance ?? 0;
  const value = Number(amount || "0");
  const fromCajas = scope === "banco" && mode === "Depósito" && depositFrom === CASH;
  const picked = (pending ?? []).filter((caja) => cajas.includes(caja._id));
  const pickedTotal = money.sum(picked.map((caja) => caja.closingAmount));
  const toggleCaja = (id: Id<"cash_sessions">) => {
    const next = cajas.includes(id) ? cajas.filter((item) => item !== id) : [...cajas, id];
    setCajas(next);
    // El monto sigue a las cajas marcadas; se puede corregir si se deposita otra cifra
    const total = money.sum((pending ?? []).filter((caja) => next.includes(caja._id)).map((caja) => caja.closingAmount));
    setAmount(total ? String(total) : "");
  };
  const needsBank = scope === "banco" && mode !== "Entre cuentas" && mode !== "Liquidación";

  const missing =
    value <= 0 ||
    (scope === "caja" && !cashOpen) ||
    (fromCajas && picked.length === 0) ||
    (scope === "banco" && (!reference.trim() || !date)) ||
    (needsBank && !bankId) ||
    (mode === "Entre cuentas" && (!bankId || !toBankId || bankId === toBankId)) ||
    (mode === "Anticipo" && !workerId) ||
    (mode === "Liquidación" && (!networkId || !bankId || value > balance)) ||
    ((mode === "Egreso" || mode === "Ingreso" || (mode === "Depósito" && !fromCajas)) && !description.trim());

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!orgId || saving || missing) return;
    setSaving(true);
    // Los movimientos bancarios llevan la fecha del comprobante; los de caja, el momento en que se hacen
    const bank = scope === "banco" ? { reference: reference.trim(), confirmedAt: timestampFor(date) } : {};
    try {
      if (mode === "Liquidación") {
        await liquidate({ orgId, paymentNetworkId: networkId as Id<"payment_networks">, bankId: bankId as Id<"banks">, amount: value, description: description.trim() || "Liquidación de red de cobro", confirmedAt: timestampFor(date), ...bank });
      } else if (mode === "Entre cuentas") {
        await createTransfer({ orgId, fromBankId: bankId as Id<"banks">, toBankId: toBankId as Id<"banks">, amount: value, description, ...bank });
      } else {
        const flow = mode === "Ingreso" || mode === "Depósito" ? "Ingreso" : "Salida";
        const cajasText = `Depósito de caja ${picked.map((caja) => day(caja.closedAt!)).join(", ")}`;
        await createTransaction({
          orgId,
          kind: mode === "Ingreso" ? "Ajuste" : mode === "Depósito" ? "Movimiento bancario" : mode,
          flow,
          method: scope === "caja" ? "Efectivo" : "Banco",
          amount: value,
          description: fromCajas ? [cajasText, description.trim()].filter(Boolean).join(": ") : description.trim() || "Anticipo de sueldo",
          source: scope === "caja" ? "Caja diaria" : fromCajas ? "Depósito de caja" : mode === "Depósito" ? "Depósito" : "Banco",
          bankId: scope === "banco" ? (bankId as Id<"banks">) : undefined,
          workerId: mode === "Anticipo" ? (workerId as Id<"clients">) : undefined,
          cashSessionIds: fromCajas ? cajas : undefined,
          ...bank,
        });
      }
      onClose();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo registrar", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  const select = (id: string, label: string, current: string, options: { value: string; label: string; name?: string; detail?: string }[], onChange: (next: string) => void) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <SelectField id={id} value={current} options={options} onChange={onChange} />
    </div>
  );

  return (
    <>
        <DrawerHeader>
          <DrawerTitle>{scope === "caja" ? "Movimiento de caja" : "Movimiento bancario"}</DrawerTitle>
          <DrawerDescription>{HELP[mode]}</DrawerDescription>
        </DrawerHeader>
        <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
          <DrawerPanel className="grid gap-4">
            {select("mode", "Tipo", mode, modes.map((item) => ({ value: item, label: item })), (next) => setMode(next as MovementMode))}
            {mode === "Depósito" && select("depositFrom", "Origen", depositFrom, [...(isManager ? [{ value: CASH, label: "Cajas" }] : []), { value: "otro", label: "Otros" }], (next) => { setDepositFrom(next); setCajas([]); setAmount(""); })}
            {fromCajas && (
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium">Cajas por depositar</legend>
                {pending === undefined ? (
                  <p className="text-xs text-muted-foreground">Cargando…</p>
                ) : pending.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No hay cierres de caja con efectivo pendiente de depositar.</p>
                ) : (
                  <div className="max-h-56 divide-y overflow-y-auto rounded-xl border">
                    {pending.map((caja) => (
                      <label key={caja._id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                        <input type="checkbox" className="size-4 accent-foreground" checked={cajas.includes(caja._id)} onChange={() => toggleCaja(caja._id)} />
                        <span className="min-w-0 flex-1 truncate">
                          {formatDay(caja.closedAt!)}
                          {caja.closedBy ? <span className="text-muted-foreground"> · {caja.closedBy}</span> : null}
                        </span>
                        <span className="font-medium tabular-nums">{money.format(caja.closingAmount)}</span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            )}
            {mode === "Liquidación" && (
              <>
                {select("network", "Red de cobro", networkId, [{ value: "", label: "Selecciona una red" }, ...(networks ?? []).filter((n) => n.status === "Activo").map((n) => ({ value: n._id as string, label: n.name }))], setNetworkId)}
                {networkId && <p className="text-xs text-muted-foreground">Saldo disponible: {money.format(balance)}</p>}
              </>
            )}
            {scope === "banco" && select("bank", mode === "Entre cuentas" ? "Sale de" : mode === "Egreso" || mode === "Anticipo" ? "Cuenta bancaria" : "Cuenta destino", bankId, bankOptions("Selecciona un banco"), setBankId)}
            {mode === "Entre cuentas" && select("toBank", "Entra en", toBankId, bankOptions("Selecciona un banco"), setToBankId)}
            {mode === "Anticipo" &&
              select("worker", "Trabajador", workerId, [{ value: "", label: "Selecciona trabajador" }, ...(workers ?? []).filter((w) => w.employmentStatus === "Activo").map((w) => ({ value: w._id, label: w.name }))], (next) => {
                setWorkerId(next);
                const name = workers?.find((w) => w._id === next)?.name;
                if (name && !description.trim()) setDescription(`Anticipo de sueldo - ${name}`);
              })}
            <div className="space-y-2">
              <Label htmlFor="amount">Monto</Label>
              <MoneyInput id="amount" value={amount} onChange={setAmount} />
              {fromCajas && picked.length > 0 && value !== pickedTotal && (
                <p className="text-xs text-warning-foreground">Las cajas marcadas suman {money.format(pickedTotal)}.</p>
              )}
            </div>
            {scope === "banco" && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="reference">N° de comprobante</Label>
                  <Input id="reference" value={reference} onChange={(e) => setReference(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="date">Fecha</Label>
                  <DateField id="date" max={format(new Date(), "yyyy-MM-dd")} value={date} onChange={setDate} />
                </div>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="description">{mode === "Depósito" && !fromCajas ? "Detalle del ingreso" : fromCajas ? "Descripción (opcional)" : "Descripción"}</Label>
              <Textarea id="description" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            {scope === "caja" && !cashOpen && <p className="text-xs text-muted-foreground">La caja diaria debe estar abierta.</p>}
          </DrawerPanel>
          <DrawerFooter>
            <DrawerClose render={<Button variant="outline" type="button">Cancelar</Button>} />
            <Button type="submit" loading={saving} disabled={missing}>Guardar</Button>
          </DrawerFooter>
        </form>
    </>
  );
}
