"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import type { BankSummary, PaymentNetworkSummary } from "./types";

type Method = "Efectivo" | "Tarjeta" | "Transferencia";
const METHODS: Method[] = ["Efectivo", "Tarjeta", "Transferencia"];

type Props = {
  visible: boolean;
  orgId: Id<"organizations">;
  title: string;
  description: string;
  enabledPaymentMethods: Method[];
  banks: BankSummary[];
  paymentNetworks: PaymentNetworkSummary[];
  onSavePaymentMethods: (methods: Method[]) => Promise<void>;
};

/** Guarda y, si falla, dice por qué. Devuelve si salió bien. */
async function attempt(action: () => Promise<unknown>) {
  try {
    await action();
    return true;
  } catch (error) {
    toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Inténtalo de nuevo.") });
    return false;
  }
}

type FieldSpec = { key: string; label: string; type?: "number" };
type Values = Record<string, string>;

/** Formulario corto en una fila: sirve para crear y para editar. */
function RowForm({ fields, initial, submitLabel, onSubmit, onCancel }: {
  fields: FieldSpec[];
  initial?: Values;
  submitLabel: string;
  onSubmit: (values: Values) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const empty = () => Object.fromEntries(fields.map((field) => [field.key, initial?.[field.key] ?? ""]));
  const [values, setValues] = useState<Values>(empty);
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="grid gap-3 md:grid-cols-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (saving || !values.name.trim()) return;
        setSaving(true);
        const ok = await onSubmit(values);
        setSaving(false);
        if (ok && !initial) setValues(empty());
      }}
    >
      {fields.map((field) => (
        <label key={field.key} className="space-y-2">
          <Label render={<span />}>{field.label}</Label>
          <Input
            type={field.type ?? "text"}
            step={field.type === "number" ? "0.01" : undefined}
            value={values[field.key]}
            onChange={(e) => setValues({ ...values, [field.key]: e.target.value })}
          />
        </label>
      ))}
      <div className="flex justify-end gap-2 md:col-span-4">
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancelar</Button>}
        <Button type="submit" loading={saving}>{submitLabel}</Button>
      </div>
    </form>
  );
}

function AccountRow({ name, detail, status, onEdit, onToggle }: {
  name: string;
  detail: string;
  status: "Activo" | "Inactivo";
  onEdit: () => void;
  onToggle: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-medium">
          {name} {status === "Inactivo" && <Badge variant="secondary" size="sm">Inactivo</Badge>}
        </p>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onEdit}>Editar</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onToggle}>{status === "Activo" ? "Desactivar" : "Activar"}</Button>
      </div>
    </div>
  );
}

const NETWORK_FIELDS: FieldSpec[] = [
  { key: "name", label: "Nombre" },
  { key: "alias", label: "Alias" },
  { key: "commission", label: "Comisión %", type: "number" },
];
const BANK_FIELDS: FieldSpec[] = [
  { key: "name", label: "Nombre" },
  { key: "bankName", label: "Banco" },
  { key: "accountNumber", label: "Número de cuenta" },
];

export function FinanzasSettingsSection({ visible, orgId, title, description, enabledPaymentMethods, banks, paymentNetworks, onSavePaymentMethods }: Props) {
  const createBank = useMutation(api.banks.create);
  const updateBank = useMutation(api.banks.update);
  const setBankStatus = useMutation(api.banks.updateStatus);
  const createNetwork = useMutation(api.payment_networks.create);
  const updateNetwork = useMutation(api.payment_networks.update);
  const setNetworkStatus = useMutation(api.payment_networks.updateStatus);
  const [editing, setEditing] = useState<string | null>(null);

  if (!visible) return null;

  const next = (status: "Activo" | "Inactivo") => (status === "Activo" ? "Inactivo" : "Activo");
  const toggleMethod = (method: Method, on: boolean) => {
    const methods = METHODS.filter((item) => (item === method ? on : enabledPaymentMethods.includes(item)));
    if (methods.length === 0) return toastManager.add({ type: "error", title: "Deja al menos un medio de pago activo" });
    void attempt(() => onSavePaymentMethods(methods));
  };

  return (
    <section className="mx-auto w-full max-w-3xl space-y-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>

      <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
        <h3 className="text-sm font-semibold">Medios de pago al cobrar</h3>
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {METHODS.map((method) => (
            <label key={method} className="flex items-center gap-2 text-sm">
              <Switch checked={enabledPaymentMethods.includes(method)} onCheckedChange={(on) => toggleMethod(method, on)} />
              {method}
            </label>
          ))}
        </div>
      </div>

      <div className="space-y-4 rounded-xl border bg-muted/20 p-4">
        <h3 className="text-sm font-semibold">Redes de cobro</h3>
        <RowForm
          fields={NETWORK_FIELDS}
          submitLabel="Añadir"
          onSubmit={(v) => attempt(() => createNetwork({ orgId, name: v.name, alias: v.alias.trim() || undefined, commissionRate: Number(v.commission || "0") }))}
        />
        {paymentNetworks.length === 0 && <p className="text-sm text-muted-foreground">No hay redes de cobro creadas aún.</p>}
        {paymentNetworks.map((network) => (
          <div key={network._id} className="rounded-xl border bg-background p-4">
            {editing === network._id ? (
              <RowForm
                fields={NETWORK_FIELDS}
                initial={{ name: network.name, alias: network.alias ?? "", commission: String(network.commissionRate) }}
                submitLabel="Guardar"
                onCancel={() => setEditing(null)}
                onSubmit={async (v) => {
                  const ok = await attempt(() => updateNetwork({ id: network._id as Id<"payment_networks">, name: v.name, alias: v.alias.trim(), commissionRate: Number(v.commission || "0") }));
                  if (ok) setEditing(null);
                  return ok;
                }}
              />
            ) : (
              <AccountRow
                name={network.name}
                status={network.status}
                detail={`${network.alias || "Sin alias"} · Comisión ${network.commissionRate.toFixed(2)}% · Saldo pendiente ${money.format(network.currentBalance)}`}
                onEdit={() => setEditing(network._id)}
                onToggle={() => void attempt(() => setNetworkStatus({ id: network._id as Id<"payment_networks">, status: next(network.status) }))}
              />
            )}
          </div>
        ))}
      </div>

      <div className="space-y-4 rounded-xl border bg-muted/20 p-4">
        <h3 className="text-sm font-semibold">Cuentas bancarias</h3>
        <RowForm
          fields={[...BANK_FIELDS, { key: "initialBalance", label: "Saldo inicial (opcional)", type: "number" }]}
          submitLabel="Añadir"
          onSubmit={(v) => attempt(() => createBank({
            orgId,
            name: v.name,
            bankName: v.bankName.trim() || undefined,
            accountNumber: v.accountNumber.trim() || undefined,
            initialBalance: v.initialBalance.trim() ? Number(v.initialBalance) : undefined,
          }))}
        />
        {banks.length === 0 && <p className="text-sm text-muted-foreground">No hay bancos creados aún.</p>}
        {banks.map((bank) => (
          <div key={bank._id} className="rounded-xl border bg-background p-4">
            {editing === bank._id ? (
              <RowForm
                fields={BANK_FIELDS}
                initial={{ name: bank.name, bankName: bank.bankName ?? "", accountNumber: bank.accountNumber ?? "" }}
                submitLabel="Guardar"
                onCancel={() => setEditing(null)}
                onSubmit={async (v) => {
                  const ok = await attempt(() => updateBank({ id: bank._id as Id<"banks">, name: v.name, bankName: v.bankName, accountNumber: v.accountNumber.trim() || undefined }));
                  if (ok) setEditing(null);
                  return ok;
                }}
              />
            ) : (
              <AccountRow
                name={bank.name}
                status={bank.status}
                detail={`${bank.bankName || "Sin banco"} · ${bank.accountNumber || "Sin cuenta"}`}
                onEdit={() => setEditing(bank._id)}
                onToggle={() => void attempt(() => setBankStatus({ id: bank._id as Id<"banks">, status: next(bank.status) }))}
              />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
