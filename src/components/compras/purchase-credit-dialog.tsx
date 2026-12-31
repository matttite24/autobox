"use client";

import { DateField } from "@/components/ui/date-field";
import { useState } from "react";
import { format } from "date-fns";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { PAYMENT_METHODS } from "@/components/compras/payment-method-fields";
import { equalPlan, type Installment } from "@convex/lib/installments";
import { TrashIcon, PlusIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";

const DAY = 24 * 60 * 60 * 1000;
const EVERY_OPTIONS = [7, 15, 30, 45, 60, 90];
const toInput = (timestamp: number) => format(new Date(timestamp), "yyyy-MM-dd");
const fromInput = (value: string) => new Date(`${value}T00:00:00`).getTime();
const EVERY_ITEMS = EVERY_OPTIONS.map((days) => ({ value: String(days), label: `${days} días` }));
const METHOD_ITEMS = PAYMENT_METHODS.map((method) => ({ value: method, label: method }));

type Row = Installment & { amountText: string };
const toRows = (plan: Installment[]): Row[] => plan.map((installment) => ({ ...installment, amountText: money.formatPlain(installment.amount).replace(/,/g, "") }));
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Plan de crédito de la compra: cuántas cuotas, cuándo vence cada una, por cuánto y con qué método se programa pagarla.
 * Las cuotas deben sumar exactamente el total de la compra.
 */
export function PurchaseCreditDialog({ purchase, total, open, onOpenChange }: { purchase: Doc<"purchases">; total: number; open: boolean; onOpenChange: (open: boolean) => void }) {
  const setCreditPlan = useMutation(api.purchases.setCreditPlan);
  const [mountedAt] = useState(() => Date.now());
  const [count, setCount] = useState(3);
  const [firstDue, setFirstDue] = useState(() => toInput(mountedAt + 30 * DAY));
  const [every, setEvery] = useState(30);
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);

  /** Regenera las cuotas iguales con los controles del generador (reemplaza lo que hubiera). */
  const regenerate = (parts: number, first: string, days: number) => {
    if (!first) return;
    setRows(toRows(equalPlan(total, parts, fromInput(first), days)));
  };

  // Al abrir: el plan guardado, o tres cuotas iguales a 30 días (ajuste de estado durante el render)
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const saved = purchase.installments;
      if (saved?.length) {
        setRows(toRows([...saved].sort((a, b) => a.dueDate - b.dueDate)));
        setCount(saved.length);
      } else {
        const first = toInput(mountedAt + 30 * DAY);
        setCount(3);
        setEvery(30);
        setFirstDue(first);
        regenerate(3, first, 30);
      }
    }
  }

  const patch = (id: string, change: Partial<Row>) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)));
  /** Ordena por fecha al salir del campo (no mientras se escribe, para que la fila no salte). */
  const sortByDate = () => setRows((current) => [...current].sort((a, b) => a.dueDate - b.dueDate));

  const paid = money.sum((purchase.payments ?? []).map((payment) => payment.amount));
  const amounts = rows.map((row) => money.parse(row.amountText));
  const planned = money.sum(amounts);
  const diff = money.sub(total, planned);
  const balanced = money.isZero(diff) && rows.length > 0;
  const valid = balanced && amounts.every((amount) => amount > 0) && rows.every((row) => Number.isFinite(row.dueDate));

  const splitEvenly = () => {
    const parts = money.allocate(total, rows.length);
    setRows((current) => current.map((row, i) => ({ ...row, amountText: money.formatPlain(parts[i]).replace(/,/g, "") })));
  };
  const putDiffOnLast = () => {
    if (rows.length === 0) return;
    const last = rows[rows.length - 1];
    const next = money.add(money.parse(last.amountText), diff);
    if (next > 0) patch(last.id, { amountText: money.formatPlain(next).replace(/,/g, "") });
  };
  const addRow = () =>
    setRows((current) => {
      const lastDue = current.reduce((max, row) => Math.max(max, row.dueDate), mountedAt);
      // La cuota nueva parte con lo que falta para cuadrar
      const missing = money.sub(total, money.sum(current.map((row) => money.parse(row.amountText))));
      return [...current, { id: newId(), dueDate: lastDue + every * DAY, amount: 0, method: current.at(-1)?.method ?? "Transferencia", amountText: missing > 0 ? money.formatPlain(missing).replace(/,/g, "") : "" }];
    });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSaving(true);
    try {
      await setCreditPlan({
        id: purchase._id,
        terms: "Credito",
        installments: rows.map((row, i) => ({ id: row.id, dueDate: row.dueDate, amount: amounts[i], method: row.method })),
      });
      toastManager.add({ type: "success", title: "Crédito registrado", description: `${rows.length} ${rows.length === 1 ? "cuota" : "cuotas"} por ${money.format(total)}.` });
      onOpenChange(false);
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar el crédito", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-3xl">
        <form onSubmit={save} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>Registrar crédito</DialogTitle>
            <DialogDescription>
              Total de la compra <span className="font-semibold tabular-nums text-foreground">{money.format(total)}</span>. Divídelo en cuotas con su fecha y método de pago programado.
              {paid > 0 && ` Lo ya pagado (${money.format(paid)}) se descuenta de las primeras cuotas.`}
            </DialogDescription>
          </DialogHeader>

          <DialogPanel className="space-y-5">
            {/* Generador: cambiar cualquiera de estos tres reparte de nuevo en cuotas iguales */}
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-muted-foreground">Repartir en cuotas iguales</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="credit-count">Cuotas</Label>
                  <Input
                    id="credit-count"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={12}
                    value={count}
                    onChange={(e) => {
                      const parts = Math.min(12, Math.max(1, Math.trunc(Number(e.target.value)) || 1));
                      setCount(parts);
                      regenerate(parts, firstDue, every);
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="credit-first">Primera cuota</Label>
                  <DateField id="credit-first" value={firstDue} onChange={(next) => { setFirstDue(next); regenerate(count, next, every); }} />
                </div>
                <div className="col-span-2 space-y-1.5 sm:col-span-1">
                  <Label htmlFor="credit-every">Una cada</Label>
                  <Select
                    value={String(every)}
                    items={EVERY_ITEMS}
                    onValueChange={(next) => {
                      const days = Number(next);
                      if (!days) return;
                      setEvery(days);
                      regenerate(count, firstDue, days);
                    }}
                  >
                    <SelectTrigger id="credit-every" aria-label="Una cada">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EVERY_ITEMS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </fieldset>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Cuotas</h3>
                <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={splitEvenly} disabled={rows.length === 0}>
                  Repartir monto en partes iguales
                </Button>
              </div>

              <div className="hidden grid-cols-[1.5rem_minmax(0,1fr)_9rem_9.5rem_2rem] gap-2 px-1 text-xs font-medium text-muted-foreground sm:grid">
                <span>#</span><span>Fecha de pago</span><span>Monto</span><span>Método programado</span><span />
              </div>

              <ol className="space-y-2">
                {rows.map((row, i) => {
                  const past = row.dueDate < mountedAt - DAY;
                  const invalidAmount = row.amountText !== "" && amounts[i] <= 0;
                  return (
                    <li key={row.id} className="grid grid-cols-2 items-end gap-2 rounded-lg border p-3 sm:grid-cols-[1.5rem_minmax(0,1fr)_9rem_9.5rem_2rem] sm:items-center sm:rounded-none sm:border-0 sm:p-0">
                      <span className="col-span-2 text-xs font-semibold text-muted-foreground sm:col-span-1 sm:text-sm sm:font-normal sm:tabular-nums">
                        <span className="sm:hidden">Cuota </span>{i + 1}
                      </span>
                      <div className="space-y-1">
                        <Label htmlFor={`due-${row.id}`} className="sm:sr-only">Fecha de pago</Label>
                        <DateField id={`due-${row.id}`} value={toInput(row.dueDate)} aria-invalid={past || undefined} onChange={(next) => patch(row.id, { dueDate: fromInput(next) })} onClose={sortByDate} />
                        {past && <p className="text-xs text-warning-foreground">Fecha ya pasada</p>}
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`amount-${row.id}`} className="sm:sr-only">Monto</Label>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                          <Input id={`amount-${row.id}`} className="pl-6 tabular-nums" type="number" inputMode="decimal" min="0" step="0.01" aria-invalid={invalidAmount || undefined} value={row.amountText} onChange={(e) => patch(row.id, { amountText: e.target.value })} />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`method-${row.id}`} className="sm:sr-only">Método programado</Label>
                        <Select value={row.method} items={METHOD_ITEMS} onValueChange={(next) => next && patch(row.id, { method: next as Installment["method"] })}>
                          <SelectTrigger id={`method-${row.id}`} aria-label={`Método de la cuota ${i + 1}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {METHOD_ITEMS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Quitar cuota ${i + 1}`} className="justify-self-end text-muted-foreground hover:text-destructive-foreground" disabled={rows.length === 1} onClick={() => setRows((current) => current.filter((r) => r.id !== row.id))}>
                        <TrashIcon className="size-4" />
                      </Button>
                    </li>
                  );
                })}
              </ol>

              <Button type="button" variant="outline" size="sm" onClick={addRow} disabled={rows.length >= 24}>
                <PlusIcon className="size-4" /> Añadir cuota
              </Button>
            </div>
          </DialogPanel>

          {/* El cuadre queda siempre a la vista, junto al botón de guardar */}
          <DialogFooter className="sm:items-center sm:justify-between">
            <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-sm", balanced ? "text-success-foreground" : "text-foreground")} aria-live="polite">
              <span>Cuotas <span className="font-semibold tabular-nums">{money.format(planned)}</span> de {money.format(total)}</span>
              <span className={cn("font-semibold", balanced ? "text-success-foreground" : "text-warning-foreground")}>
                {balanced ? "· Cuadra" : diff > 0 ? `· Faltan ${money.format(diff)}` : `· Sobran ${money.format(Math.abs(diff))}`}
              </span>
              {!balanced && rows.length > 0 && (
                <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={putDiffOnLast}>
                  Ajustar la última cuota
                </Button>
              )}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <DialogClose render={<Button type="button" variant="ghost" />}>Cancelar</DialogClose>
              <Button type="submit" disabled={saving || !valid}>{saving ? "Guardando..." : "Guardar crédito"}</Button>
            </div>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
