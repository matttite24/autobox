"use client";

import { bankOption, OptionText } from "@/components/finanzas/bank-option";
import { useState } from "react";
import Image from "next/image";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ordenes/number-input";
import { Input } from "@/components/ui/input";
import { InsetPanel } from "@/components/ordenes/inset-panel";
import { Label } from "@/components/ui/label";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toastManager } from "@/components/ui/toast";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { ArrowLeftRightIcon, BanknoteIcon, CalendarIcon, CreditCardIcon, TagIcon, WalletIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { useOrg } from "@/components/providers/org-provider";
import { isStaleCash } from "@convex/lib/dates";
import * as money from "@convex/lib/money";

type OrderPayment = {
  id: string;
  amount: number;
  method: "Efectivo" | "Tarjeta" | "Transferencia";
  bankId?: Id<"banks">;
  networkId?: Id<"payment_networks">;
  date: number;
  reference?: string;
};

const METHOD_ICONS: Record<string, typeof WalletIcon> = { Efectivo: BanknoteIcon, Tarjeta: CreditCardIcon, Transferencia: ArrowLeftRightIcon };

interface OrderPaymentsPanelProps {
  entityId: Id<"work_orders"> | Id<"sales">;
  entityType?: "order" | "sale";
  payments?: OrderPayment[];
  saldo: number;
  /** Solo muestra los cobros (p. ej. los de una orden anulada). */
  readOnly?: boolean;
}

export function OrderPaymentsPanel({ entityId, entityType = "order", payments, saldo, readOnly = false }: OrderPaymentsPanelProps) {
  const { orgId } = useOrg();
  const addOrderPayment = useMutation(api.work_orders.addPayment);
  const addSalePayment = useMutation(api.sales.addPayment);
  const removeOrderPayment = useMutation(api.work_orders.removePayment);
  const removeSalePayment = useMutation(api.sales.removePayment);
  const banks = useQuery(api.banks.get, orgId ? { orgId } : "skip");
  const paymentNetworks = useQuery(api.payment_networks.get, orgId ? { orgId } : "skip");
  const openCashSession = useQuery(api.finances.getOpenCashSession, orgId ? { orgId } : "skip");
  const staleCash = !!openCashSession && isStaleCash(openCashSession.openedAt);
  const noCash = openCashSession === null || staleCash;
  const isSale = entityType === "sale";
  const paymentList = payments ?? [];

  const [newPayment, setNewPayment] = useState({
    amount: (saldo > 0 ? saldo : 0) as number | string,
    method: "Efectivo",
    bankId: "",
    networkId: "",
    reference: ""
  });

  const [saving, setSaving] = useState(false);
  // Se pidió registrar sin el comprobante: el campo lo señala hasta que se escriba
  const [missingReference, setMissingReference] = useState(false);

  // Solo los medios activos en Ajustes → Finanzas
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const methods: string[] = settings?.enabledPaymentMethods.length ? settings.enabledPaymentMethods : ["Efectivo", "Tarjeta", "Transferencia"];
  if (!methods.includes(newPayment.method)) setNewPayment({ ...newPayment, method: methods[0] });

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(newPayment.amount) || 0;
    // Mientras guarda no se acepta otro envío: duplicaría el movimiento
    if (amountNum <= 0 || saving) return;
    if (newPayment.method === "Tarjeta" && !newPayment.networkId) {
      toastManager.add({
        type: "error",
        title: "Red requerida",
        description: "Debes seleccionar una red de cobro para registrar tarjeta.",
      });
      return;
    }
    if (newPayment.method === "Transferencia" && !newPayment.bankId) {
      toastManager.add({
        type: "error",
        title: "Banco requerido",
        description: "Debes seleccionar un banco para registrar una transferencia.",
      });
      return;
    }
    if (newPayment.method !== "Efectivo" && !newPayment.reference.trim()) {
      setMissingReference(true);
      toastManager.add({ type: "error", title: "Falta el comprobante", description: "Escribe el número de comprobante para registrar el pago." });
      return;
    }

    const payment: OrderPayment = {
      id: crypto.randomUUID(),
      amount: amountNum,
      method: newPayment.method as "Efectivo" | "Tarjeta" | "Transferencia",
      bankId: newPayment.method === "Transferencia" ? (newPayment.bankId as Id<"banks">) || undefined : undefined,
      networkId: newPayment.method === "Tarjeta" ? (newPayment.networkId as Id<"payment_networks">) || undefined : undefined,
      date: Date.now(),
      reference: newPayment.reference?.trim() || undefined
    };
    
    setSaving(true);
    try {
      if (isSale) {
        await addSalePayment({ id: entityId as Id<"sales">, payment });
      } else {
        await addOrderPayment({ id: entityId as Id<"work_orders">, payment });
      }
      toastManager.add({ type: "success", title: "Pago registrado", description: "El pago ha sido registrado." });
      setNewPayment({ amount: "", method: "Efectivo", bankId: "", networkId: "", reference: "" });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo registrar el pago", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  const showReferenceError = missingReference && newPayment.method !== "Efectivo" && !newPayment.reference.trim();

  const handleRemovePayment = async (paymentId: string) => {
    try {
      if (isSale) {
        await removeSalePayment({ id: entityId as Id<"sales">, paymentId });
      } else {
        await removeOrderPayment({ id: entityId as Id<"work_orders">, paymentId });
      }
      toastManager.add({ type: "success", title: "Pago eliminado", description: "El pago se eliminó correctamente." });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo eliminar el pago", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const formFields = (
    <>
            <div className="bg-muted p-4 rounded-lg flex justify-between items-center -mb-2">
              <span className="font-medium text-muted-foreground">Saldo Pendiente</span>
              <span className={`text-xl font-bold ${saldo <= 0 ? 'text-success-foreground' : ''}`}>
                {money.format(Math.max(0, saldo))}
              </span>
            </div>
            
            <Field>
              <FieldLabel>Monto ($)</FieldLabel>
              <NumberInput autoFocus min={0.01} step={0.01} value={newPayment.amount} onValueChange={(v) => setNewPayment({ ...newPayment, amount: v })} />
            </Field>
            
            <div className="space-y-3">
              <Label>Método de Pago</Label>
              <div className="grid grid-cols-3 gap-2">
                {methods.map((method) => {
                  const Icon = METHOD_ICONS[method] ?? WalletIcon;
                  const selected = newPayment.method === method;
                  return (
                    <button
                      key={method}
                      type="button"
                      aria-pressed={selected}
                      disabled={method === "Efectivo" && noCash}
                      onClick={() => setNewPayment({ ...newPayment, method })}
                      className={cn(
                        "flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
                        selected ? "border-foreground bg-muted" : "text-muted-foreground hover:bg-muted/50",
                      )}
                    >
                      <Icon className="size-6" />
                      <span className="max-w-full truncate">{method}</span>
                    </button>
                  );
                })}
              </div>
              {noCash ? (
                <p className="text-xs text-muted-foreground">
                  {staleCash ? "La caja es de un día anterior: ciérrala y abre la de hoy para cobrar en efectivo." : "La caja diaria debe estar abierta para registrar cobros en efectivo."}
                </p>
              ) : null}
            </div>
            
            {newPayment.method !== "Efectivo" && (
              <div className="space-y-2">
                <Label htmlFor="cobro-comprobante">Comprobante</Label>
                <Input
                  id="cobro-comprobante"
                  aria-required
                  aria-invalid={showReferenceError}
                  placeholder={newPayment.method === "Transferencia" ? "N° de transacción o referencia" : "N° de transacción"}
                  value={newPayment.reference}
                  onChange={(e) => setNewPayment({...newPayment, reference: e.target.value})}
                />
                {showReferenceError && <p role="alert" className="text-xs text-destructive-foreground">Falta el número de comprobante.</p>}
              </div>
            )}

            {newPayment.method === "Tarjeta" && (
              <Field>
                <FieldLabel>Red de cobro</FieldLabel>
                <Select
                  value={newPayment.networkId || null}
                  onValueChange={(val) => setNewPayment({ ...newPayment, networkId: (val as string | null) ?? "" })}
                  items={(paymentNetworks ?? [])
                    .filter((network) => network.status === "Activo")
                    .map((network) => ({ value: network._id, label: `${network.name} · ${network.commissionRate.toFixed(2)}%` }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Selecciona una red" />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    {paymentNetworks?.filter((network) => network.status === "Activo").map((network) => (
                      <SelectItem key={network._id} value={network._id}>
                        {network.name} · {network.commissionRate.toFixed(2)}%
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>Obligatorio para pagos con tarjeta.</FieldDescription>
              </Field>
            )}

              {newPayment.method === "Transferencia" && (
                <Field>
                  <FieldLabel>Banco destino</FieldLabel>
                  <Select
                    value={newPayment.bankId || null}
                    onValueChange={(val) => setNewPayment({ ...newPayment, bankId: (val as string | null) ?? "" })}
                    items={(banks ?? []).filter((bank) => bank.status !== "Inactivo").map(bankOption)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona un banco" />
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      {banks?.filter((bank) => bank.status !== "Inactivo").map((bank) => (
                        <SelectItem key={bank._id} value={bank._id}>
                          <OptionText option={bankOption(bank)} />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldDescription>Obligatorio para transferencias.</FieldDescription>
                </Field>
            )}

    </>
  );

  const history = (
    <>
            {/* Lista de pagos realizados */}
            {paymentList.length > 0 && (
              <div>
                <h4 className="font-medium text-sm mb-3">Historial de Pagos</h4>
                <div className="space-y-2">
                  {paymentList.map((payment) => (
                    <InsetPanel key={payment.id} className="flex justify-between items-center p-2.5">
                      <div className="flex flex-col">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm">{money.format(payment.amount)}</span>
                          <span className="text-xs px-1.5 py-0.5 bg-muted rounded-sm text-muted-foreground">
                            {payment.method}
                            {payment.method === "Tarjeta" && payment.networkId ? ` · ${paymentNetworks?.find((n) => n._id === payment.networkId)?.name ?? "Red"}` : ""}
                            {payment.method === "Transferencia" && payment.bankId ? ` · ${banks?.find((b) => b._id === payment.bankId)?.name ?? "Banco"}` : ""}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1"><CalendarIcon className="h-3 w-3" /> {new Date(payment.date).toLocaleDateString()}</span>
                          {payment.reference && <span className="flex items-center gap-1 truncate max-w-[120px]" title={payment.reference}><TagIcon className="h-3 w-3" /> {payment.reference}</span>}
                        </div>
                      </div>
                      {!readOnly && (
                        <ConfirmDeleteButton
                          className="shrink-0"
                          label={`Eliminar el pago de ${money.format(payment.amount)}`}
                          onConfirm={() => handleRemovePayment(payment.id)}
                        />
                      )}
                    </InsetPanel>
                  ))}
                </div>
              </div>
            )}
    </>
  );

  const empty = (text: string) => (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
      <Image src="/Dummies/Money%20With%20Wings.avif" alt="" width={96} height={96} unoptimized />
      <p>{text}</p>
    </div>
  );

  if (readOnly) return paymentList.length > 0 ? history : empty("No se registraron pagos.");

  return (
    <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <form onSubmit={handleAddPayment} className="grid content-start gap-5">
        {formFields}
        <Button type="submit" className="w-full" loading={saving} disabled={(Number(newPayment.amount) || 0) <= 0}>
          Registrar pago
        </Button>
      </form>
      <div>{paymentList.length > 0 ? history : empty("Aún no hay pagos registrados.")}</div>
    </div>
  );
}
