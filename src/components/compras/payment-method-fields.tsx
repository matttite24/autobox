"use client";

import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const PAYMENT_METHODS = ["Efectivo", "Tarjeta", "Transferencia", "Cheque"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type PaymentDraft = {
  amount: number | string;
  method: PaymentMethod;
  bankId: string;
  networkId: string;
  reference: string;
};

export const emptyPaymentDraft = (amount: number | string = ""): PaymentDraft => ({
  amount,
  method: "Efectivo",
  bankId: "",
  networkId: "",
  reference: "",
});

/** Falta el destino que exige el método (banco para transferencia o cheque, red para tarjeta). */
export const paymentDraftInvalid = (draft: PaymentDraft) =>
  (Number(draft.amount) || 0) <= 0 ||
  ((draft.method === "Transferencia" || draft.method === "Cheque") && !draft.bankId) ||
  (draft.method === "Tarjeta" && !draft.networkId);

/** Argumentos de las mutaciones de pago a partir del borrador. */
export const paymentDraftArgs = (draft: PaymentDraft) => ({
  amount: Number(draft.amount),
  method: draft.method,
  bankId: draft.method === "Transferencia" || draft.method === "Cheque" ? (draft.bankId as Id<"banks">) : undefined,
  networkId: draft.method === "Tarjeta" ? (draft.networkId as Id<"payment_networks">) : undefined,
  reference: draft.method !== "Efectivo" ? draft.reference.trim() || undefined : undefined,
});

/** Monto, método y destino de un pago a proveedor. Lo comparten el pago de una factura y el abono por proveedor. */
export function PaymentMethodFields({ value, onChange }: { value: PaymentDraft; onChange: (value: PaymentDraft) => void }) {
  const { orgId } = useOrg();
  const banks = useQuery(api.banks.get, orgId ? { orgId } : "skip");
  const networks = useQuery(api.payment_networks.get, orgId ? { orgId } : "skip");
  const openCashSession = useQuery(api.finances.getOpenCashSession, orgId ? { orgId } : "skip");
  const activeNetworks = (networks ?? []).filter((network) => network.status === "Activo");
  const set = (patch: Partial<PaymentDraft>) => onChange({ ...value, ...patch });

  return (
    <>
      <div className="space-y-2">
        <Label>Monto ($)</Label>
        <Input
          autoFocus
          type="number"
          min="0.01"
          step="0.01"
          value={value.amount}
          onChange={(e) => set({ amount: e.target.value === "" ? "" : parseFloat(e.target.value) })}
        />
      </div>

      <div className="space-y-3">
        <Label>Método de pago</Label>
        <div className="flex flex-wrap gap-2">
          {PAYMENT_METHODS.map((method) => (
            <Button
              key={method}
              type="button"
              variant={value.method === method ? "default" : "outline"}
              className="flex-1"
              disabled={method === "Efectivo" && !openCashSession}
              onClick={() => set({ method })}
            >
              {method}
            </Button>
          ))}
        </div>
        {!openCashSession && (
          <p className="text-xs text-muted-foreground">La caja diaria debe estar abierta para registrar pagos en efectivo.</p>
        )}
      </div>

      {value.method === "Tarjeta" && (
        <div className="space-y-2">
          <Label>Red de cobro</Label>
          <Select
            value={value.networkId || null}
            onValueChange={(next) => set({ networkId: (next as string | null) ?? "" })}
            items={activeNetworks.map((network) => ({ value: network._id, label: `${network.name} · ${network.commissionRate.toFixed(2)}%` }))}
          >
            <SelectTrigger aria-label="Red de cobro">
              <SelectValue placeholder="Selecciona una red" />
            </SelectTrigger>
            <SelectContent>
              {activeNetworks.map((network) => (
                <SelectItem key={network._id} value={network._id}>
                  {network.name} · {network.commissionRate.toFixed(2)}%
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {(value.method === "Transferencia" || value.method === "Cheque") && (
        <div className="space-y-2">
          <Label>Banco de origen</Label>
          <Select
            value={value.bankId || null}
            onValueChange={(next) => set({ bankId: (next as string | null) ?? "" })}
            items={(banks ?? []).map((bank) => ({ value: bank._id, label: bank.name }))}
          >
            <SelectTrigger aria-label="Banco de origen">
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
        </div>
      )}

      {value.method !== "Efectivo" && (
        <div className="space-y-2">
          <Label>Referencia / comprobante</Label>
          <Input placeholder="N° de transacción, cheque, etc." value={value.reference} onChange={(e) => set({ reference: e.target.value })} />
        </div>
      )}
    </>
  );
}
