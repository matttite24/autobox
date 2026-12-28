"use client";

import { bankOption, OptionText } from "@/components/finanzas/bank-option";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { isStaleCash } from "@convex/lib/dates";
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
  reference: string;
};

export const emptyPaymentDraft = (amount: number | string = ""): PaymentDraft => ({
  amount,
  method: "Efectivo",
  bankId: "",
  reference: "",
});

/** Falta el destino que exige el método (banco para transferencia o cheque, red para tarjeta). */
export const paymentDraftInvalid = (draft: PaymentDraft) =>
  (Number(draft.amount) || 0) <= 0 ||
  ((draft.method === "Transferencia" || draft.method === "Cheque") && !draft.bankId);

/** Argumentos de las mutaciones de pago a partir del borrador. */
export const paymentDraftArgs = (draft: PaymentDraft) => ({
  amount: Number(draft.amount),
  method: draft.method,
  bankId: draft.method !== "Efectivo" && draft.bankId ? (draft.bankId as Id<"banks">) : undefined,
  reference: draft.method !== "Efectivo" ? draft.reference.trim() || undefined : undefined,
});

/** Monto, método y destino de un pago a proveedor. Lo comparten el pago de una factura y el abono por proveedor. */
export function PaymentMethodFields({ value, onChange }: { value: PaymentDraft; onChange: (value: PaymentDraft) => void }) {
  const { orgId } = useOrg();
  const banks = useQuery(api.banks.get, orgId ? { orgId } : "skip");
  const openCashSession = useQuery(api.finances.getOpenCashSession, orgId ? { orgId } : "skip");
  const staleCash = !!openCashSession && isStaleCash(openCashSession.openedAt);
  const noCash = !openCashSession || staleCash;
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
              disabled={method === "Efectivo" && noCash}
              onClick={() => set({ method })}
            >
              {method}
            </Button>
          ))}
        </div>
        {noCash && (
          <p className="text-xs text-muted-foreground">
            {staleCash ? "La caja es de un día anterior: ciérrala y abre la de hoy para pagar en efectivo." : "La caja diaria debe estar abierta para registrar pagos en efectivo."}
          </p>
        )}
      </div>

      {value.method !== "Efectivo" && (
        <div className="space-y-2">
          <Label>{value.method === "Tarjeta" ? "Cuenta que se debita (opcional)" : "Banco de origen"}</Label>
          <Select
            value={value.bankId || null}
            onValueChange={(next) => set({ bankId: (next as string | null) ?? "" })}
            items={(banks ?? []).filter((bank) => bank.status !== "Inactivo").map(bankOption)}
          >
            <SelectTrigger aria-label="Banco de origen">
              <SelectValue placeholder="Selecciona un banco" />
            </SelectTrigger>
            <SelectContent>
              {banks?.filter((bank) => bank.status !== "Inactivo").map((bank) => (
                <SelectItem key={bank._id} value={bank._id}>
                  <OptionText option={bankOption(bank)} />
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
