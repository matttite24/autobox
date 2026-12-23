"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { InsetPanel } from "@/components/ordenes/inset-panel";
import { useDebounce } from "@/hooks/use-debounce";
import { PencilEdit01Icon } from "hugeicons-react";
import { ItemSearchInput } from "./item-search-input";
import { ProfitPlanEditor } from "./profit-plan-editor";
import { errorMessage, notifyError, notifySuccess } from "./use-items-target";
import { useAddActions } from "./use-add-actions";
import type { InventoryItem, ItemDraft, ItemsTarget, OrderItem } from "./types";
import * as money from "@convex/lib/money";

const EMPTY_DRAFT: ItemDraft = { description: "", quantity: 1, unitPrice: 0 };

function matchesSearch(item: InventoryItem, term: string) {
  if (!term) return true;
  const t = term.toLowerCase();
  return (
    item.name.toLowerCase().includes(t) ||
    (item.sku || item.code).toLowerCase().includes(t) ||
    item.code.toLowerCase().includes(t) ||
    (item.description || "").toLowerCase().includes(t)
  );
}

/** Búsqueda en inventario: clic en una fila añade 1 unidad; el lápiz abre el editor de planes. */
export function InventoryPicker({ target, onDone }: { target: ItemsTarget; onDone: () => void }) {
  const { items, orgId } = target;
  const { saveItems, pricing, availableOf, addInventoryItem: addOne } = useAddActions(target);
  const inventory = useQuery(api.inventory.get, orgId ? { orgId, categoryId: undefined } : "skip") as
    | InventoryItem[]
    | undefined;

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 250);
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [draft, setDraft] = useState<ItemDraft>(EMPTY_DRAFT);

  const visible = (inventory || []).filter((item) => matchesSearch(item, debouncedSearch));
  const openEditor = (item: InventoryItem) => {
    setSelected(item);
    setSelectedPlanId(pricing.defaultPlanId);
    setDraft({
      description: item.description?.trim() || item.name,
      quantity: 1,
      unitPrice: pricing.priceFor(item),
    });
  };

  const submitEditor = async () => {
    if (!selected) return;
    const available = availableOf(selected);
    const quantity = Number(draft.quantity) || 1;
    if (pricing.isStockRestricted && quantity > available) {
      return notifyError(`Solo hay ${available} unidad(es) disponibles de "${selected.name}".`, "Stock insuficiente");
    }
    const unitPrice = Number(draft.unitPrice) || selected.salePrice;
    const orderItem: OrderItem = {
      id: crypto.randomUUID(),
      type: "part",
      description: draft.description.trim() || selected.description?.trim() || selected.name,
      quantity,
      unitPrice,
      total: quantity * unitPrice,
      inventoryId: selected._id,
    };
    try {
      await saveItems([...items, orderItem]);
      notifySuccess("Item añadido", "El registro se guardó correctamente.");
      setSelected(null);
      onDone();
    } catch (error) {
      notifyError(errorMessage(error, "No se pudo guardar el item."));
    }
  };

  return (
    <div className="space-y-2">
      <Label>Buscar en Inventario</Label>
      <ItemSearchInput value={search} onChange={setSearch} placeholder="Buscar repuesto por nombre o código" />

      <InsetPanel className="max-h-48 overflow-y-auto">
        {visible.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted-foreground">No hay productos que coincidan con la búsqueda.</p>
        ) : (
          visible.map((item) => {
            const available = availableOf(item);
            const noStock = pricing.isStockRestricted && available <= 0;
            const isSelected = selected?._id === item._id;
            return (
              <div
                key={item._id}
                role="button"
                tabIndex={0}
                aria-disabled={noStock}
                onClick={() => !noStock && addOne(item)}
                onKeyDown={(e) => {
                  if (!noStock && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    addOne(item);
                  }
                }}
                className={`flex w-full items-center justify-between gap-3 border-b px-3 py-2 text-left last:border-b-0 transition-colors ${
                  isSelected
                    ? "bg-primary/10 border-primary/40 ring-1 ring-primary/30"
                    : noStock
                      ? "cursor-not-allowed opacity-50"
                      : "cursor-pointer hover:bg-muted/60"
                }`}
              >
                <div className="min-w-0">
                  <span className="truncate text-sm font-medium">{item.name}</span>
                  <div className="truncate text-xs text-muted-foreground">
                    {item.sku || item.code} · {pricing.isStockRestricted ? `Disponible ${available}` : `Stock ${item.quantity}`}
                    {noStock && <span className="ml-1 text-destructive-foreground font-medium">· Sin stock</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold">{money.format(item.salePrice)}</span>
                  {!noStock && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-xs"
                      className={`rounded-full ${isSelected ? "bg-primary text-primary-foreground border-primary hover:bg-primary/90" : "text-muted-foreground"}`}
                      aria-label={`Configurar precio de ${item.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditor(item);
                      }}
                    >
                      <PencilEdit01Icon className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </InsetPanel>

      {selected && (
        <ProfitPlanEditor
          item={selected}
          draft={draft}
          onDraftChange={setDraft}
          plans={pricing.plans}
          selectedPlanId={selectedPlanId}
          onSelectPlan={(plan, basePrice) => {
            setSelectedPlanId(plan.id);
            setDraft({ ...draft, description: selected.description?.trim() || selected.name, unitPrice: basePrice });
          }}
          taxRate={pricing.taxRate}
          maxQuantity={availableOf(selected)}
          onClose={() => setSelected(null)}
          onSubmit={submitEditor}
        />
      )}
    </div>
  );
}
