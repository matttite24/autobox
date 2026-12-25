"use client";

import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";

type Props = {
  visible: boolean;
  formId?: string;
  title: string;
  description: string;
  commercialName: string;
  fiscalName: string;
  taxRate: number;
  zeroTaxRate: number;
  /** Selector de proveedor de facturación electrónica. */
  billing?: React.ReactNode;
  onSave: (next: {
    commercialName: string;
    fiscalName?: string;
    taxRate: number;
    zeroTaxRate: number;
  }) => Promise<void>;
};

export function FiscalSettingsSection({
  visible, formId, title, description,
  commercialName, fiscalName, taxRate, zeroTaxRate,
  onSave, billing,
}: Props) {
  const [tax, setTax] = useState(String(taxRate));
  const [zeroTax, setZeroTax] = useState(String(zeroTaxRate));

  if (!visible) return null;

  return (
    <section className="mx-auto w-full max-w-3xl space-y-8">
      {/* IVA */}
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
            try {
              await onSave({
                commercialName,
                fiscalName,
                taxRate: Number(tax || "0"),
                zeroTaxRate: Number(zeroTax || "0"),
              });
              toastManager.add({ type: "success", title: "Guardado", description: "Los ajustes fiscales se actualizaron." });
            } catch (error) {
              toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Inténtalo de nuevo.") });
            }
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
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
