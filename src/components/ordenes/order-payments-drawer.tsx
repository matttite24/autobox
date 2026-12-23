"use client";

import { useState } from "react";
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
import {
  Drawer,
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
} from "@/components/ui/drawer";
import { toastManager } from "@/components/ui/toast";
import { Calendar01Icon, Delete02Icon, Tag01Icon } from "hugeicons-react";
import { useOrg } from "@/components/providers/org-provider";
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

interface OrderPaymentsPanelProps {
  entityId: Id<"work_orders"> | Id<"sales">;
  entityType?: "order" | "sale";
  payments?: OrderPayment[];
  saldo: number;
  /** "inline": dos columnas dentro de una pestaña; "drawer": columna única con pie de botones. */
  layout?: "inline" | "drawer";
}

interface OrderPaymentsDrawerProps extends Omit<OrderPaymentsPanelProps, "layout"> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function OrderPaymentsPanel({ entityId, entityType = "order", payments, saldo, layout = "inline" }: OrderPaymentsPanelProps) {
  const { orgId } = useOrg();
  const updateOrderPayments = useMutation(api.work_orders.updatePayments);
  const updateSalePayments = useMutation(api.sales.updatePayments);
  const banks = useQuery(api.banks.get, orgId ? { orgId } : "skip");
  const paymentNetworks = useQuery(api.payment_networks.get, orgId ? { orgId } : "skip");
  const openCashSession = useQuery(api.finances.getOpenCashSession, orgId ? { orgId } : "skip");
  const isSale = entityType === "sale";
  const paymentList = payments ?? [];

  const [newPayment, setNewPayment] = useState({
    amount: (saldo > 0 ? saldo : 0) as number | string,
    method: "Efectivo",
    bankId: "",
    networkId: "",
    reference: ""
  });

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(newPayment.amount) || 0;
    if (amountNum <= 0) return;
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
    
    const payment: OrderPayment = {
      id: crypto.randomUUID(),
      amount: amountNum,
      method: newPayment.method as "Efectivo" | "Tarjeta" | "Transferencia",
      bankId: newPayment.method === "Transferencia" ? (newPayment.bankId as Id<"banks">) || undefined : undefined,
      networkId: newPayment.method === "Tarjeta" ? (newPayment.networkId as Id<"payment_networks">) || undefined : undefined,
      date: Date.now(),
      reference: newPayment.reference?.trim() || undefined
    };
    
    const newPayments = [...paymentList, payment];

    try {
      if (isSale) {
        await updateSalePayments({
          id: entityId as Id<"sales">,
          payments: newPayments,
        });
      } else {
        await updateOrderPayments({
          id: entityId as Id<"work_orders">,
          payments: newPayments,
        });
      }
      toastManager.add({ type: "success", title: "Pago registrado", description: "El pago ha sido registrado." });
      setNewPayment({ amount: "", method: "Efectivo", bankId: "", networkId: "", reference: "" });
    } catch {
      toastManager.add({ type: "error", title: "Error", description: "No se pudo registrar el pago." });
    }
  };

  const transferNeedsBank = newPayment.method === "Transferencia" && !newPayment.bankId;
  const cardNeedsNetwork = newPayment.method === "Tarjeta" && !newPayment.networkId;

  const handleRemovePayment = async (paymentId: string) => {
    try {
      const newPayments = paymentList.filter((p) => p.id !== paymentId);
      if (isSale) {
        await updateSalePayments({
          id: entityId as Id<"sales">,
          payments: newPayments
        });
      } else {
        await updateOrderPayments({
          id: entityId as Id<"work_orders">,
          payments: newPayments
        });
      }
      toastManager.add({ type: "success", title: "Pago eliminado", description: "El pago fue removido exitosamente." });
    } catch {
      toastManager.add({ type: "error", title: "Error", description: "No se pudo eliminar el pago." });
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
              <div className="flex flex-wrap gap-2">
                {["Efectivo", "Tarjeta", "Transferencia"].map((method) => (
                  <Button
                    key={method}
                    type="button"
                    variant={newPayment.method === method ? "default" : "outline"}
                    className="flex-1"
                    disabled={method === "Efectivo" && openCashSession !== undefined && !openCashSession}
                    onClick={() => setNewPayment({...newPayment, method})}
                  >
                    {method}
                  </Button>
                ))}
              </div>
              {openCashSession === null ? (
                <p className="text-xs text-muted-foreground">
                  La caja diaria debe estar abierta para registrar cobros en efectivo.
                </p>
              ) : null}
            </div>
            
            {newPayment.method !== "Efectivo" && (
              <div className="space-y-2">
                <Label>Referencia / Comprobante</Label>
                <Input 
                  placeholder={newPayment.method === "Transferencia" ? "N° de transacción o referencia" : "N° de transacción"}
                  value={newPayment.reference}
                  onChange={(e) => setNewPayment({...newPayment, reference: e.target.value})}
                />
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
                  <SelectContent>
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
                    items={(banks ?? []).map((bank) => ({ value: bank._id, label: bank.name }))}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecciona un banco" />
                    </SelectTrigger>
                    <SelectContent>
                      {banks?.map((bank) => (
                        <SelectItem key={bank._id} value={bank._id}>
                          {bank.name}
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
                            {payment.method === "Tarjeta" && payment.networkId ? ` · ${payment.networkId}` : ""}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1"><Calendar01Icon className="h-3 w-3" /> {new Date(payment.date).toLocaleDateString()}</span>
                          {payment.reference && <span className="flex items-center gap-1 truncate max-w-[120px]" title={payment.reference}><Tag01Icon className="h-3 w-3" /> {payment.reference}</span>}
                          {payment.bankId && <span className="rounded-full bg-muted px-1.5 py-0.5 text-3xs">Banco</span>}
                        </div>
                      </div>
                      <Button 
                        type="button"
                        variant="ghost" 
                        size="icon-sm" 
                        className="h-7 w-7 text-destructive-foreground hover:bg-destructive/10 shrink-0"
                        onClick={() => handleRemovePayment(payment.id)}
                      >
                        <Delete02Icon className="h-4 w-4" />
                      </Button>
                    </InsetPanel>
                  ))}
                </div>
              </div>
            )}
    </>
  );

  if (layout === "drawer") {
    return (
      <form onSubmit={handleAddPayment} className="flex flex-col flex-1 min-h-0">
        <DrawerPanel className="grid gap-6">
          {formFields}
          {paymentList.length > 0 && <div className="border-t pt-4">{history}</div>}
        </DrawerPanel>

        <DrawerFooter>
          <DrawerClose render={<Button type="button" variant="ghost" />}>Cancelar</DrawerClose>
          <Button type="submit" disabled={(Number(newPayment.amount) || 0) <= 0 || transferNeedsBank || cardNeedsNetwork}>
            Guardar
          </Button>
        </DrawerFooter>
      </form>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <form onSubmit={handleAddPayment} className="grid content-start gap-5">
        {formFields}
        <Button type="submit" className="w-full" disabled={(Number(newPayment.amount) || 0) <= 0 || transferNeedsBank || cardNeedsNetwork}>
          Registrar pago
        </Button>
      </form>
      <div>
        {paymentList.length > 0 ? history : (
          <div className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
            Aún no hay pagos registrados.
          </div>
        )}
      </div>
    </div>
  );
}

export function OrderPaymentsDrawer({ open, onOpenChange, ...panelProps }: OrderPaymentsDrawerProps) {
  return (
    <Drawer position="right" open={open} onOpenChange={onOpenChange}>
      <DrawerPopup variant="straight" className="max-w-md">
        <DrawerHeader>
          <DrawerTitle>Registrar Pago</DrawerTitle>
          <DrawerDescription>Agrega un nuevo pago para esta orden.</DrawerDescription>
        </DrawerHeader>
        <OrderPaymentsPanel {...panelProps} layout="drawer" />
      </DrawerPopup>
    </Drawer>
  );
}
