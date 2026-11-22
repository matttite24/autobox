import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ordenes/number-input";
import { calculatePriceFromPlan } from "./pricing";
import type { InventoryItem, ItemDraft, ProfitPlan } from "./types";
import * as money from "@convex/lib/money";

interface ProfitPlanEditorProps {
  item: InventoryItem;
  draft: ItemDraft;
  onDraftChange: (draft: ItemDraft) => void;
  plans: ProfitPlan[];
  selectedPlanId: string;
  onSelectPlan: (plan: ProfitPlan, basePrice: number) => void;
  taxRate: number;
  maxQuantity: number;
  onClose: () => void;
  onSubmit: () => void;
}

/** Panel para ajustar cantidad, precio y plan de ganancia antes de añadir un producto. */
export function ProfitPlanEditor({
  item,
  draft,
  onDraftChange,
  plans,
  selectedPlanId,
  onSelectPlan,
  taxRate,
  maxQuantity,
  onClose,
  onSubmit,
}: ProfitPlanEditorProps) {
  const restricted = Number.isFinite(maxQuantity);

  return (
    <div className="space-y-2 rounded-xl border bg-background p-3 mt-3">
      <div className="flex items-center justify-between gap-3">
        <Label className="text-sm font-semibold">{item.name}</Label>
        <span className="text-2xs text-muted-foreground">IVA {taxRate}%</span>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="listQuantity">
            Cantidad
            {restricted && <span className="ml-1 text-xs text-muted-foreground">(máx {maxQuantity})</span>}
          </Label>
          <NumberInput
            id="listQuantity"
            min={1}
            max={restricted ? maxQuantity : undefined}
            value={draft.quantity}
            onValueChange={(v) => onDraftChange({ ...draft, quantity: v })}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="listPrice">Precio editable ($) + IVA</Label>
          <NumberInput
            id="listPrice"
            min={0}
            step={0.01}
            value={draft.unitPrice}
            onValueChange={(v) => onDraftChange({ ...draft, unitPrice: v })}
          />
        </div>
      </div>

      <div className="grid gap-2">
        {plans.map((plan) => {
          const basePrice = calculatePriceFromPlan(item.costPrice ?? 0, plan.percentage, plan.rounding);
          const ivaAmount = money.percent(basePrice, taxRate);
          const active = plan.id === selectedPlanId;
          return (
            <Button
              key={plan.id}
              type="button"
              variant="outline"
              onClick={() => onSelectPlan(plan, basePrice)}
              className={`h-auto w-full justify-between rounded-lg px-3 py-2 text-left text-sm font-normal ${
                active ? "border-primary bg-primary/5" : ""
              }`}
            >
              <div className="min-w-0">
                <p className="font-medium">{plan.name}</p>
                <p className="text-xs text-muted-foreground">{plan.percentage}%</p>
              </div>
              <div className="text-right">
                <p className="font-semibold">{money.format(money.add(basePrice, ivaAmount))}</p>
                <p className="text-2xs text-muted-foreground">
                  Base {money.format(basePrice)} + IVA {money.format(ivaAmount)}
                </p>
              </div>
            </Button>
          );
        })}
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cerrar
        </Button>
        <Button type="button" size="sm" onClick={onSubmit}>
          Añadir ítem
        </Button>
      </div>
    </div>
  );
}
