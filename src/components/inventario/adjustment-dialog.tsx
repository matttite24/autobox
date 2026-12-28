"use client";

import { roundQty } from "@convex/lib/units";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { toastManager } from "@/components/ui/toast";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";

export const ADJUSTMENT_REASONS = [
  "Conteo físico",
  "Merma / Daño",
  "Robo / Pérdida",
  "Corrección de error",
  "Devolución",
  "Otro",
] as const;

export type AdjustableItem = {
  _id: Id<"inventory">;
  name: string;
  sku?: string;
  code: string;
  quantity: number;
};

export function AdjustmentDialog({
  orgId,
  items,
  open,
  onOpenChange,
  onDone,
}: {
  orgId: Id<"organizations">;
  items: AdjustableItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const createAdjustment = useMutation(api.inventory_adjustments.create);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [reason, setReason] = useState<string>("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);

  // Existencias reales al abrir: la selección puede venir de otra página o de hace rato. Esa es la cantidad que se
  // "vio"; si cambia antes de guardar (una orden descontó stock), el servidor pide revisar en lugar de pisarla.
  const fresh = useQuery(api.inventory.quantities, open && items.length > 0 ? { orgId, ids: items.map((i) => i._id) } : "skip");
  const [baseline, setBaseline] = useState<Record<string, number> | null>(null);

  // Al abrir, precarga cada producto con su stock actual (patrón de ajuste en render)
  if (open !== wasOpen) {
    setWasOpen(open);
    setBaseline(null);
    if (open) {
      setQuantities(Object.fromEntries(items.map((i) => [i._id, String(i.quantity)])));
      setReason("");
      setNote("");
    }
  }
  if (open && baseline === null && fresh) {
    setBaseline(fresh);
    setQuantities(Object.fromEntries(items.map((i) => [i._id, String(fresh[i._id] ?? i.quantity)])));
  }
  const rows = items.map((i) => ({ ...i, quantity: baseline?.[i._id] ?? i.quantity }));

  const parsedQty = (id: string): number | null => {
    const raw = quantities[id];
    if (raw === undefined || raw.trim() === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };

  const changes = rows.filter((i) => {
    const q = parsedQty(i._id);
    return q !== null && q !== i.quantity;
  });
  const hasInvalid = rows.some((i) => parsedQty(i._id) === null);
  const canSubmit = changes.length > 0 && !hasInvalid && reason !== "" && (reason !== "Otro" || note.trim() !== "");

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    try {
      const res = await createAdjustment({
        orgId,
        reason,
        note: note.trim() || undefined,
        items: changes.map((i) => ({ inventoryId: i._id, newQuantity: parsedQty(i._id)!, expectedQuantity: baseline?.[i._id] })),
      });
      toastManager.add({
        type: "success",
        title: `Ajuste AJ-${String(res.number).padStart(4, "0")} registrado`,
        description: `Se ajustaron ${res.adjustedCount} productos. El reporte quedó en el historial de ajustes.`,
      });
      onOpenChange(false);
      onDone();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo ajustar", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Ajuste de inventario</DialogTitle>
          <DialogDescription>
            Indica la cantidad real de cada producto. El ajuste queda registrado de forma permanente
            con tu usuario, fecha y motivo, y genera un reporte de auditoría.
          </DialogDescription>
        </DialogHeader>

        <DialogPanel className="space-y-4">
          <div className="overflow-hidden rounded-xl border">
            <div className="max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur-sm">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">Producto</th>
                    <th className="px-3 py-2 text-left font-medium text-muted-foreground">SKU</th>
                    <th className="px-3 py-2 text-right font-medium text-muted-foreground">Stock actual</th>
                    <th className="px-3 py-2 text-right font-medium text-muted-foreground">Cantidad real</th>
                    <th className="px-3 py-2 text-right font-medium text-muted-foreground">Diferencia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((item) => {
                    const q = parsedQty(item._id);
                    const delta = q === null ? null : roundQty(q - item.quantity);
                    return (
                      <tr key={item._id}>
                        <td className="max-w-[200px] truncate px-3 py-2 font-medium">{item.name}</td>
                        <td className="px-3 py-2 font-mono text-muted-foreground">{item.sku ?? item.code}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{item.quantity}</td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            value={quantities[item._id] ?? ""}
                            onChange={(e) => setQuantities((prev) => ({ ...prev, [item._id]: e.target.value }))}
                            className={cn("h-8 w-24 text-right tabular-nums ml-auto", q === null && "border-destructive")}
                            aria-label={`Cantidad real de ${item.name}`}
                          />
                        </td>
                        <td
                          className={cn(
                            "px-3 py-2 text-right font-medium tabular-nums",
                            delta === null || delta === 0
                              ? "text-muted-foreground"
                              : delta > 0
                                ? "text-success-foreground"
                                : "text-destructive-foreground"
                          )}
                        >
                          {delta === null ? "—" : delta === 0 ? "Sin cambio" : delta > 0 ? `+${delta}` : delta}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">Motivo del ajuste</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {ADJUSTMENT_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={cn(
                    "rounded-xl border px-3 py-2 text-left text-sm font-medium transition-colors",
                    reason === r ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-muted-foreground/40"
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">
              Observaciones {reason === "Otro" ? "(obligatorio)" : "(opcional)"}
            </Label>
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Detalle adicional para el reporte de auditoría..."
              rows={2}
            />
          </div>
        </DialogPanel>

        <DialogFooter variant="default">
          <p className="mr-auto text-xs text-muted-foreground">
            {changes.length > 0
              ? `${changes.length} de ${rows.length} productos cambian`
              : "Ningún producto cambia todavía"}
          </p>
          <DialogClose render={<Button variant="outline" size="sm" />}>
            Cancelar
          </DialogClose>
          <Button size="sm" disabled={!canSubmit || saving} onClick={handleSubmit}>
            {saving ? "Registrando…" : `Registrar ajuste (${changes.length})`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
