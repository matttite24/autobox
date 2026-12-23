"use client";

import { useState } from "react";
import { SelectField } from "@/components/ui/select-field";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";

type Props = {
  visible: boolean;
  formId?: string;
  title: string;
  description: string;
  commercialName: string;
  fiscalName: string;
  taxRate: number;
  zeroTaxRate: number;
  currency: string;
  roundingMode: "none" | "nearest" | "up" | "down";
  /** Selector de proveedor de facturación electrónica. */
  billing?: React.ReactNode;
  onSave: (next: {
    commercialName: string;
    fiscalName?: string;
    taxRate: number;
    zeroTaxRate: number;
    roundingMode: "none" | "nearest" | "up" | "down";
    currency: string;
  }) => Promise<void>;
};

export function FiscalSettingsSection({
  visible, formId, title, description,
  commercialName, fiscalName, taxRate, zeroTaxRate, currency, roundingMode,
  onSave, billing,
}: Props) {
  const [saving, setSaving] = useState(false);
  const [tax, setTax] = useState(String(taxRate));
  const [zeroTax, setZeroTax] = useState(String(zeroTaxRate));
  const [rounding, setRounding] = useState(roundingMode);
  const [curr, setCurr] = useState(currency);

  if (!visible) return null;

  return (
    <section className="mx-auto w-full max-w-3xl space-y-8">
      {/* IVA y moneda */}
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
        <form
          id={formId}
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            try {
              await onSave({
                commercialName,
                fiscalName,
                taxRate: Number(tax || "0"),
                zeroTaxRate: Number(zeroTax || "0"),
                roundingMode: rounding,
                currency: curr,
              });
              toastManager.add({ type: "success", title: "Guardado", description: "Los ajustes fiscales se actualizaron." });
            } finally {
              setSaving(false);
            }
          }}
        >
          <div className="grid gap-4 md:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="currency">Moneda</Label>
              <SelectField
                id="currency"
                value={curr}
                options={["USD", "EUR", "MXN", "COP", "ARS", "PEN"].map((value) => ({ value, label: value }))}
                onChange={setCurr}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="roundingMode">Redondeo</Label>
              <SelectField
                id="roundingMode"
                value={rounding}
                options={[{ value: "none", label: "Sin redondeo" }, { value: "nearest", label: "Al más cercano" }, { value: "up", label: "Hacia arriba" }, { value: "down", label: "Hacia abajo" }]}
                onChange={(next) => setRounding(next as typeof rounding)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="taxRate">IVA general (%)</Label>
              <Input id="taxRate" type="number" min="0" step="0.01" value={tax} onChange={(e) => setTax(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="zeroTaxRate">IVA 0 (%)</Label>
              <Input id="zeroTaxRate" type="number" min="0" step="0.01" value={zeroTax} onChange={(e) => setZeroTax(e.target.value)} />
            </div>
          </div>
        </form>
      </div>

      <div className="border-t" />

      {billing}
    </section>
  );
}
