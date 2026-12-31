"use client";

import { useState } from "react";
import { SelectField } from "@/components/ui/select-field";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import type { ProfitPlan } from "./types";

type Props = {
  visible: boolean;
  formId?: string;
  title: string;
  description: string;
  profitPlans: ProfitPlan[];
  defaultProfitPlanId?: string;
  allowNegativeStock?: boolean;
  onSave: (next: { profitPlans: ProfitPlan[]; defaultProfitPlanId?: string; allowNegativeStock: boolean }) => Promise<void>;
};

export function InventarioSettingsSection({ visible, formId, title, description, profitPlans, defaultProfitPlanId, allowNegativeStock, onSave }: Props) {

  const [plans, setPlans] = useState<ProfitPlan[]>(profitPlans);
  const [defaultPlanId, setDefaultPlanId] = useState(defaultProfitPlanId || plans[0]?.id || "");
  const [negativeStock, setNegativeStock] = useState(allowNegativeStock ?? false);

  const editablePlans = Array.from({ length: 3 }, (_, index) => plans[index] ?? {
    id: `plan-${index + 1}`,
    name: ["Plan 1", "Plan 2", "Plan 3"][index],
    percentage: [20, 35, 50][index],
    rounding: "nearest" as const,
  });

  if (!visible) return null;

  return (
    <section className="mx-auto w-full max-w-3xl space-y-4">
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
            await onSave({ profitPlans: editablePlans, defaultProfitPlanId: defaultPlanId || undefined, allowNegativeStock: negativeStock });
            toastManager.add({ type: "success", title: "Guardado", description: "Los ajustes de inventario se actualizaron." });
          } catch (err: unknown) {
            const msg = errorMessage(err, "No se pudieron guardar los ajustes.");
            toastManager.add({ type: "error", title: "Error al guardar", description: msg });
          }
        }}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/20 p-4">
            <div>
              <p className="text-sm font-medium">Permitir stock negativo</p>
              <p className="text-xs text-muted-foreground">Permite vender o añadir productos a órdenes aunque no haya stock disponible.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={negativeStock}
              aria-label="Permitir stock negativo"
              onClick={() => setNegativeStock(!negativeStock)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${negativeStock ? "bg-primary" : "bg-input"}`}
            >
              <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg transition-transform ${negativeStock ? "translate-x-5" : "translate-x-0"}`} />
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/20 p-4">
            <span className="text-sm font-medium">Plan por defecto</span>
            <SelectField
              label="Plan predeterminado"
              className="w-auto min-w-56"
              value={defaultPlanId}
              options={editablePlans.map((plan) => ({ value: plan.id as string, label: `${plan.name} · ${plan.percentage}%` }))}
              onChange={setDefaultPlanId}
            />
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Planes de rentabilidad</h3>
            <div className="space-y-3">
              {editablePlans.map((plan, index) => (
                <div key={plan.id} className="rounded-xl border bg-muted/20 p-4">
                  <div className="grid grid-cols-2 items-end gap-3 sm:flex">
                    <div className="col-span-2 min-w-0 flex-1 space-y-2">
                      <Label htmlFor={`profit-plan-name-${index}`}>Nombre</Label>
                      <Input
                        id={`profit-plan-name-${index}`}
                        value={plan.name}
                        onChange={(e) => {
                          const next = [...plans];
                          next[index] = { ...plan, id: plan.id, name: e.target.value };
                          setPlans(next);
                        }}
                      />
                    </div>
                    <div className="min-w-0 space-y-2 sm:w-32">
                      <Label htmlFor={`profit-plan-percentage-${index}`}>Porcentaje</Label>
                      <Input
                        id={`profit-plan-percentage-${index}`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={plan.percentage}
                        onChange={(e) => {
                          const next = [...plans];
                          next[index] = { ...plan, id: plan.id, percentage: Number(e.target.value || "0") };
                          setPlans(next);
                        }}
                      />
                    </div>
                    <div className="min-w-0 space-y-2 sm:w-36">
                      <Label htmlFor={`profit-plan-rounding-${index}`}>Redondeo</Label>
                      <SelectField
                        id={`profit-plan-rounding-${index}`}
                        value={plan.rounding}
                        options={[{ value: "none", label: "Sin redondeo" }, { value: "nearest", label: "Al más cercano" }, { value: "up", label: "Hacia arriba" }, { value: "down", label: "Hacia abajo" }]}
                        onChange={(rounding) => {
                          const next = [...plans];
                          next[index] = { ...plan, id: plan.id, rounding: rounding as ProfitPlan["rounding"] };
                          setPlans(next);
                        }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </form>
    </section>
  );
}
