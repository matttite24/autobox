"use client";

import { formatDay } from "@/lib/format-day";
import { DateField } from "@/components/ui/date-field";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { format } from "date-fns";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { ChevronLeftIcon } from "@/components/icons";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toastManager } from "@/components/ui/toast";

export const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
export const monthLabel = (year: number, month: number) => `${MONTHS[month - 1]} ${year}`;

export function ReconciliationView({ id, onBack }: { id: Id<"bank_reconciliations">; onBack: () => void }) {
  const data = useQuery(api.reconciliations.get, { id });
  const setMarked = useMutation(api.reconciliations.setMarked);
  const updateBalances = useMutation(api.reconciliations.updateBalances);
  const close = useMutation(api.reconciliations.close);
  const reopen = useMutation(api.reconciliations.reopen);
  const remove = useMutation(api.reconciliations.remove);
  const [onlyPending, setOnlyPending] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [adding, setAdding] = useState(false);

  if (!data) return <div className="space-y-4"><Skeleton className="h-9 w-64 max-w-full" /><Skeleton className="h-24 w-full rounded-xl" /><Skeleton className="h-64 w-full rounded-xl" /></div>;
  const closed = data.status === "Cerrada";
  const balanced = money.compare(data.difference, 0) === 0;
  const items = onlyPending ? data.items.filter((item) => !item.marked) : data.items;

  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };
  const mark = (transactionIds: Id<"finance_transactions">[], marked: boolean) => run(() => setMarked({ id, transactionIds, marked }));
  const saveBalance = (field: "openingBalance" | "closingBalance", value: string) => {
    if (value === "" || Number(value) === data[field]) return;
    void run(() => updateBalances({ id, openingBalance: data.openingBalance, closingBalance: data.closingBalance, [field]: Number(value) }));
  };

  const balanceInput = (label: string, field: "openingBalance" | "closingBalance") => (
    <label className="block space-y-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Input key={data[field]} type="number" step="0.01" disabled={closed} defaultValue={data[field].toFixed(2)} onBlur={(e) => saveBalance(field, e.target.value)} />
    </label>
  );
  const figure = (label: string, value: number) => (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-base font-semibold tabular-nums">{money.format(value)}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="icon-sm" aria-label="Volver" onClick={onBack}>
          <ChevronLeftIcon className="size-4" />
        </Button>
        <h2 className="text-base font-semibold">{monthLabel(data.year, data.month)} · {data.bankName}</h2>
        <Badge variant={closed ? "default" : "outline"}>{data.status}</Badge>
        <div className="ms-auto flex flex-wrap gap-2">
          {closed ? (
            <Button variant="outline" size="sm" onClick={() => run(() => reopen({ id }))}>Reabrir</Button>
          ) : (
            <>
              <Button
                variant={confirmingDelete ? "destructive" : "ghost"}
                size="sm"
                onBlur={() => setConfirmingDelete(false)}
                onClick={() => (confirmingDelete ? run(async () => { await remove({ id }); onBack(); }) : setConfirmingDelete(true))}
              >
                {confirmingDelete ? "Confirmar" : "Eliminar"}
              </Button>
              <Button variant="outline" size="sm" onClick={() => setAdding((v) => !v)}>Agregar del banco</Button>
              <Button size="sm" disabled={!balanced} onClick={() => run(() => close({ id }))}>Cerrar conciliación</Button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 rounded-xl border bg-background p-4 sm:grid-cols-3 xl:grid-cols-6">
        {balanceInput("Saldo inicial", "openingBalance")}
        {figure("Ingresos marcados", data.income)}
        {figure("Salidas marcadas", data.expense)}
        {figure("Saldo conciliado", data.calculated)}
        {balanceInput("Saldo final del estado", "closingBalance")}
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Diferencia</p>
          <p className={`text-base font-semibold tabular-nums ${balanced ? "text-success-foreground" : "text-warning-foreground"}`}>
            {balanced ? "Cuadrado" : money.format(data.difference)}
          </p>
        </div>
      </div>

      {adding && !closed && <BankMovement orgId={data.orgId} bankId={data.bankId} from={data.from} to={data.to} onDone={() => setAdding(false)} />}

      <div className="@container rounded-xl border bg-background">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2 text-sm">
          <span className="text-muted-foreground">Marcados: {data.marked} · Pendientes: {data.pending}</span>
          <label className="flex items-center gap-2">
            <Checkbox checked={onlyPending} onCheckedChange={(v) => setOnlyPending(v === true)} />
            Solo pendientes
          </label>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label="Marcar todos"
                  disabled={closed || data.items.length === 0}
                  checked={data.items.length > 0 && data.pending === 0}
                  onCheckedChange={(v) => mark(data.items.map((item) => item._id), v === true)}
                />
              </TableHead>
              <TableHead className="hidden @2xl:table-cell">Fecha</TableHead>
              <TableHead>Detalle</TableHead>
              <TableHead className="text-right @2xl:hidden">Monto</TableHead>
              <TableHead className="hidden text-right @2xl:table-cell">Ingreso</TableHead>
              <TableHead className="hidden text-right @2xl:table-cell">Salida</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item._id} className={closed ? undefined : "cursor-pointer"} onClick={() => !closed && mark([item._id], !item.marked)}>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox aria-label={`Conciliar ${item.description}`} disabled={closed} checked={item.marked} onCheckedChange={(v) => mark([item._id], v === true)} />
                </TableCell>
                <TableCell className="hidden tabular-nums @2xl:table-cell">
                  {formatDay(item.confirmedAt)}
                  {item.confirmedAt < data.from && <span className="block text-xs text-muted-foreground">mes anterior</span>}
                </TableCell>
                <TableCell className="min-w-32 whitespace-normal break-words leading-snug">
                  <span className="block">{item.description || item.kind}</span>
                  <span className="block text-xs text-muted-foreground">{item.kind} · {item.source}</span>
                  <span className="block text-xs text-muted-foreground @2xl:hidden">{formatDay(item.confirmedAt)}{item.confirmedAt < data.from ? " · mes anterior" : ""}</span>
                </TableCell>
                <TableCell className={cn("text-right font-medium tabular-nums @2xl:hidden", item.flow === "Ingreso" ? "text-success-foreground" : "text-destructive-foreground")}>
                  {item.flow === "Ingreso" ? "+" : "-"}{money.format(item.amount)}
                </TableCell>
                <TableCell className="hidden text-right tabular-nums @2xl:table-cell">{item.flow === "Ingreso" ? money.format(item.amount) : ""}</TableCell>
                <TableCell className="hidden text-right tabular-nums @2xl:table-cell">{item.flow === "Salida" ? money.format(item.amount) : ""}</TableCell>
              </TableRow>
            ))}
            {items.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  {onlyPending ? "No queda nada pendiente." : "No hay movimientos de esta cuenta en el mes."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** Lo que aparece en el estado de cuenta y no estaba en el sistema: comisiones, intereses, depósitos. */
function BankMovement({ orgId, bankId, from, to, onDone }: { orgId: Id<"organizations">; bankId: Id<"banks">; from: number; to: number; onDone: () => void }) {
  const createTransaction = useMutation(api.finances.createTransaction);
  const [date, setDate] = useState(() => format(Math.min(to, Date.now()), "yyyy-MM-dd"));
  const [flow, setFlow] = useState<"Ingreso" | "Salida">("Salida");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await createTransaction({
        orgId,
        bankId,
        kind: "Movimiento bancario",
        flow,
        method: "Banco",
        source: "Banco",
        amount: Number(amount),
        description: description.trim(),
        confirmedAt: new Date(`${date}T12:00:00`).getTime(),
      });
      onDone();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo registrar", description: errorMessage(error, "Inténtalo de nuevo.") });
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3 rounded-xl border bg-background p-4 sm:grid-cols-[10rem_8rem_1fr_8rem_auto]">
      <DateField aria-label="Fecha" min={format(from, "yyyy-MM-dd")} max={format(to, "yyyy-MM-dd")} value={date} onChange={setDate} />
      <SelectField label="Tipo" value={flow} options={[{ value: "Salida", label: "Salida" }, { value: "Ingreso", label: "Ingreso" }]} onChange={setFlow} />
      <Input aria-label="Descripción" required placeholder="Comisión bancaria" value={description} onChange={(e) => setDescription(e.target.value)} />
      <Input aria-label="Monto" required type="number" min="0.01" step="0.01" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <Button type="submit" loading={saving}>Agregar</Button>
    </form>
  );
}
