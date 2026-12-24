"use client";

import { useMemo, useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogDescription, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { Alert01Icon, CheckmarkCircle01Icon, PackageReceiveIcon } from "hugeicons-react";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";
import type { Id } from "@convex/_generated/dataModel";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchSelect } from "@/components/ui/search-select";

type Purchase = Doc<"purchases">;
export type NewProduct = { lineId: string; name: string; salePrice: number; categoryId?: Id<"categories"> };

/** Valor del desplegable para la categoría que el servidor crea si hace falta. */
const DEFAULT_CATEGORY = "importados";

/** Variación de costo respecto al último que tenía el producto a partir de la cual se avisa. */
const COST_JUMP = 0.25;

type Check = { id: string; label: string; kind: "load" | "manual"; stock?: { from: number; to: number }; cost?: { from: number; to: number; pct: number | null }; warnings: string[] };

/**
 * Comprobador previo a cargar la compra al inventario: muestra, línea por línea, cómo cambiará el stock y el costo,
 * y marca lo que conviene revisar (líneas sin producto, costo en cero, saltos de costo). Confirmar ejecuta la carga.
 */
export function PurchaseLoadDialog({
  purchase,
  open,
  onOpenChange,
  onConfirm,
  blocker,
}: {
  purchase: Purchase;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (newProducts: NewProduct[], thenPay: boolean) => Promise<void>;
  /** Motivo por el que no se puede cargar todavía (p. ej. plan de crédito incompleto). */
  blocker?: string;
}) {
  const ids = (purchase.items ?? []).flatMap((line) => (line.inventoryId ? [line.inventoryId] : []));
  const inventory = useQuery(api.inventory.byIds, open ? { orgId: purchase.orgId, ids } : "skip");
  const [loading, setLoading] = useState(false);
  // Líneas sin producto: se crean salvo que se desmarquen. Nombre y precio solo se guardan si se cambian.
  const [skipped, setSkipped] = useState<Record<string, boolean>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [margin, setMargin] = useState("30");
  const [category, setCategory] = useState(DEFAULT_CATEGORY);
  const pending = (purchase.items ?? []).filter((line) => !line.inventoryId);
  const categories = useQuery(api.categories.list, open && pending.length ? { orgId: purchase.orgId } : "skip");
  const categoryOptions = [
    { value: DEFAULT_CATEGORY, label: "Importados" },
    ...(categories ?? []).filter((c) => c.name !== "Importados").map((c) => ({ value: c._id as string, label: c.name })).sort((a, b) => a.label.localeCompare(b.label, "es")),
  ];
  const nameOf = (line: Purchase["items"][number]) => names[line.id] ?? line.description;
  const priceOf = (line: Purchase["items"][number]) => prices[line.id] ?? String(money.round(line.unitCost * (1 + (Number(margin) || 0) / 100)));
  const creating = pending.filter((line) => !skipped[line.id]);
  const incomplete = creating.some((line) => !nameOf(line).trim() || priceOf(line).trim() === "" || !(Number(priceOf(line)) >= 0));

  const checks = useMemo<Check[] | undefined>(() => {
    if (!inventory) return undefined;
    const byId = new Map(inventory.map((item) => [item._id, item]));
    const added = new Map<string, number>();
    return (purchase.items ?? []).map((line) => {
      const product = line.inventoryId ? byId.get(line.inventoryId) : undefined;
      if (!line.inventoryId || !product) {
        return {
          id: line.id,
          label: line.description,
          kind: "manual" as const,
          warnings: line.inventoryId ? ["El producto ya no existe: la línea no se carga."] : [],
        };
      }
      // Dos líneas del mismo producto se suman: el stock "antes" de la segunda ya incluye la primera
      const before = product.quantity + (added.get(product._id) ?? 0);
      added.set(product._id, (added.get(product._id) ?? 0) + line.quantity);
      const previousCost = product.costPrice ?? 0;
      const pct = previousCost > 0 ? (line.unitCost - previousCost) / previousCost : null;
      const warnings: string[] = [];
      if (line.unitCost === 0) warnings.push("El costo es $0.");
      if (pct !== null && Math.abs(pct) >= COST_JUMP) warnings.push(`El costo ${pct > 0 ? "subió" : "bajó"} ${Math.round(Math.abs(pct) * 100)}% frente al último.`);
      if (product.status === "Inactivo") warnings.push("El producto está inactivo.");
      return {
        id: line.id,
        label: product.name,
        kind: "load" as const,
        stock: { from: before, to: before + line.quantity },
        cost: { from: previousCost, to: line.unitCost, pct },
        warnings,
      };
    });
  }, [inventory, purchase.items]);

  const lines = purchase.items ?? [];
  const loadable = (checks?.filter((c) => c.kind === "load").length ?? 0) + creating.length;
  const units = lines.reduce((sum, line, i) => (checks?.[i]?.kind === "load" || (!line.inventoryId && !skipped[line.id]) ? sum + line.quantity : sum), 0);
  const warned = checks?.filter((c) => c.warnings.length > 0).length ?? 0;

  const cannotLoad = loading || checks === undefined || (purchase.items ?? []).length === 0 || Boolean(blocker) || incomplete;

  const confirm = async (thenPay: boolean) => {
    setLoading(true);
    try {
      await onConfirm(
        creating.map((line) => ({
          lineId: line.id,
          name: nameOf(line).trim(),
          salePrice: Number(priceOf(line)),
          categoryId: category === DEFAULT_CATEGORY ? undefined : (category as Id<"categories">),
        })),
        thenPay,
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !loading && onOpenChange(next)}>
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Cargar compra al inventario</DialogTitle>
          <DialogDescription>
            Revisa cómo cambiará el inventario. Al confirmar, cada producto suma su cantidad y su costo queda como el último costo de compra. Después ya no se podrán editar los ítems.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-4">
          {blocker && <p className="rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm font-medium text-destructive-foreground">{blocker}</p>}
          {checks === undefined ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Comprobando datos...</p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3 text-center">
                {[
                  ["Productos a cargar", loadable],
                  ["Unidades", units],
                  ["Por revisar", warned],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border bg-muted/30 px-3 py-2">
                    <p className={cn("text-xl font-bold tabular-nums", label === "Por revisar" && warned > 0 && "text-warning-foreground")}>{value}</p>
                    <p className="text-xs text-muted-foreground">{label}</p>
                  </div>
                ))}
              </div>

              {pending.length > 0 && (
                <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                  <p className="text-sm font-medium">
                    {pending.length === 1 ? "1 línea sin producto" : `${pending.length} líneas sin producto`}: las marcadas se crean al confirmar.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
                    <div className="space-y-1">
                      <Label>Categoría de los nuevos</Label>
                      <SearchSelect label="Categoría de los nuevos" value={category} options={categoryOptions} onChange={setCategory} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="new-margin">Ganancia %</Label>
                      <Input id="new-margin" type="number" min="0" step="any" value={margin} onChange={(e) => { setMargin(e.target.value); setPrices({}); }} />
                    </div>
                  </div>
                </div>
              )}

              <ul className="divide-y rounded-lg border">
                {checks.map((check, i) => (
                  <li key={check.id} className="space-y-1 px-3 py-2.5 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2">
                        {check.warnings.length > 0 ? (
                          <Alert01Icon className="size-4 shrink-0 text-warning-foreground" aria-label="Revisar" />
                        ) : (
                          <CheckmarkCircle01Icon className="size-4 shrink-0 text-success-foreground" aria-label="Correcto" />
                        )}
                        <span className="truncate font-medium">{check.label}</span>
                        {!lines[i].inventoryId && !skipped[check.id] && <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs">Nuevo</span>}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {lines[i].quantity} × {money.format(lines[i].unitCost)}
                      </span>
                    </div>
                    {check.kind === "load" && check.stock && check.cost && (
                      <p className="pl-6 text-xs text-muted-foreground tabular-nums">
                        Stock {check.stock.from} → <span className="font-medium text-foreground">{check.stock.to}</span>
                        <span className="mx-2">·</span>
                        Costo {money.format(check.cost.from)} → <span className="font-medium text-foreground">{money.format(check.cost.to)}</span>
                        {check.cost.pct !== null && check.cost.pct !== 0 && ` (${check.cost.pct > 0 ? "+" : ""}${Math.round(check.cost.pct * 100)}%)`}
                      </p>
                    )}
                    {!lines[i].inventoryId && (
                      <div className="space-y-2 pl-6">
                        <label className="flex w-fit items-center gap-2 text-xs">
                          <Checkbox checked={!skipped[check.id]} onCheckedChange={(checked) => setSkipped((prev) => ({ ...prev, [check.id]: checked !== true }))} />
                          Crear en el inventario
                        </label>
                        {skipped[check.id] ? (
                          <p className="text-xs text-muted-foreground">Línea manual: no entra al inventario.</p>
                        ) : (
                          <div className="grid gap-2 sm:grid-cols-[1fr_9rem]">
                            <Input aria-label="Nombre del producto nuevo" value={nameOf(lines[i])} onChange={(e) => setNames((prev) => ({ ...prev, [check.id]: e.target.value }))} />
                            <Input aria-label="Precio de venta sin IVA" title="Precio de venta sin IVA" type="number" min="0" step="0.01" value={priceOf(lines[i])} onChange={(e) => setPrices((prev) => ({ ...prev, [check.id]: e.target.value }))} />
                          </div>
                        )}
                        {!skipped[check.id] && (
                          <p className="text-xs text-muted-foreground">
                            Nombre y precio de venta sin IVA{lines[i].code ? ` · SKU ${lines[i].code}` : ""}
                          </p>
                        )}
                      </div>
                    )}
                    {check.warnings.map((warning) => (
                      <p key={warning} className="pl-6 text-xs font-medium text-warning-foreground">{warning}</p>
                    ))}
                  </li>
                ))}
              </ul>

              {loadable === 0 && (
                <p className="rounded-lg bg-warning/8 px-3 py-2 text-sm text-warning-foreground">
                  Ninguna línea está enlazada a un producto: la compra se registrará como recibida, pero el inventario no cambiará.
                </p>
              )}
            </>
          )}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" disabled={loading} />}>Cancelar</DialogClose>
          <Button variant="outline" disabled={cannotLoad} onClick={() => confirm(false)}>
            {loading ? "Cargando..." : "Solo cargar"}
          </Button>
          <Button variant="success" disabled={cannotLoad} onClick={() => confirm(true)}>
            <PackageReceiveIcon className="size-4" />
            Cargar y pagar
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
