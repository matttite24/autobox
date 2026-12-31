"use client";

import { StockText } from "@/components/inventario/stock-text";
import { useHeavyQuery } from "@/hooks/use-stable-query";
import { useDebounce } from "@/hooks/use-debounce";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Doc } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { productCodes } from "@/components/compras/code-input";
import { CloseIcon, PlusIcon, SearchIcon } from "@/components/icons";
import * as money from "@convex/lib/money";

type Purchase = Doc<"purchases">;
type Inventory = Doc<"inventory">;

/** Agrega líneas a la compra: busca en el inventario (trae el último costo) o escribe una línea manual. */
export function PurchaseItemAdder({ purchase }: { purchase: Purchase }) {
  const updateItems = useMutation(api.purchases.updateItems);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Inventory | null>(null);
  const [description, setDescription] = useState("");
  const [quantity, setQuantity] = useState<number | string>(1);
  const [unitCost, setUnitCost] = useState<number | string>("");
  const [saving, setSaving] = useState(false);

  const term = useDebounce(search.trim());
  const [deepTerm, setDeepTerm] = useState("");
  const found = useHeavyQuery(api.inventory.searchForOrder, term && !picked ? { orgId: purchase.orgId, term, limit: 6, deep: deepTerm === term } : "skip");
  const matches = term && !picked ? ((found?.items ?? []) as Inventory[]) : [];
  const similar = term && !picked && matches.length === 0 ? ((found?.suggestions ?? []) as Inventory[]) : [];
  const canSearchAll = Boolean(term && !picked && found?.partial);

  const reset = () => {
    setSearch("");
    setPicked(null);
    setDescription("");
    setQuantity(1);
    setUnitCost("");
  };

  const pick = (item: Inventory) => {
    setPicked(item);
    setSearch(item.name);
    setUnitCost(item.costPrice ?? "");
  };

  const label = (picked?.name ?? (description || search)).trim();
  const qty = Number(quantity) || 0;
  const cost = Number(unitCost);
  const valid = label.length > 0 && qty > 0 && Number.isFinite(cost) && cost >= 0 && unitCost !== "";

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const current = purchase.items ?? [];
    // El mismo producto al mismo costo suma cantidad en la línea que ya existe
    const same = picked ? current.find((item) => item.inventoryId === picked._id && item.unitCost === cost) : undefined;
    const items = same
      ? current.map((item) => (item.id === same.id ? { ...item, quantity: item.quantity + qty, total: money.mul(cost, item.quantity + qty) } : item))
      : [...current, { id: crypto.randomUUID(), inventoryId: picked?._id, code: picked ? picked.sku || picked.code : undefined, description: label, quantity: qty, unitCost: cost, total: money.mul(cost, qty) }];
    setSaving(true);
    try {
      await updateItems({ id: purchase._id, items });
      reset();
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo agregar el ítem", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={add} className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_6rem_8rem_auto]">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9 *:data-[slot=input]:pe-9"
            placeholder="Buscar por nombre, código o N° de parte, o escribir una línea manual"
            aria-label="Producto o descripción"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPicked(null); setDescription(e.target.value); }}
          />
          {search && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="absolute right-1.5 top-1/2 z-10 -translate-y-1/2 text-muted-foreground"
              aria-label="Limpiar búsqueda"
              onClick={(e) => {
                reset();
                e.currentTarget.parentElement?.querySelector("input")?.focus();
              }}
            >
              <CloseIcon className="size-4" />
            </Button>
          )}
          {(matches.length > 0 || canSearchAll) && (
            <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border bg-popover p-1 shadow-lg" role="listbox">
              {matches.length === 0 && (
                <li className="px-3 py-2 text-sm text-muted-foreground">{similar.length ? "Sin coincidencias. Quizás buscabas:" : "Sin coincidencias."}</li>
              )}
              {[...matches, ...similar].map((item) => (
                <li key={item._id}>
                  <button type="button" role="option" aria-selected={false} onClick={() => pick(item)} className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-accent">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{item.name}</span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">{productCodes(item)}</span>
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground"><StockText quantity={item.quantity} minQuantity={item.minQuantity} />{item.costPrice !== undefined ? ` · ${money.format(item.costPrice)}` : ""}</span>
                  </button>
                </li>
              ))}
              {canSearchAll && (
                <li>
                  <Button type="button" variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => setDeepTerm(term)}>
                    Buscar en todo el catálogo
                  </Button>
                </li>
              )}
            </ul>
          )}
        </div>
        <Input type="number" min="0" step="any" aria-label="Cantidad" placeholder="Cant." value={quantity} onChange={(e) => setQuantity(e.target.value === "" ? "" : parseFloat(e.target.value))} />
        <Input type="number" min="0" step="0.01" aria-label="Costo unitario" placeholder="Costo" value={unitCost} onChange={(e) => setUnitCost(e.target.value === "" ? "" : parseFloat(e.target.value))} />
        <Button type="submit" disabled={saving || !valid}>
          <PlusIcon className="size-4" />
          Agregar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {picked ? `Se suma al inventario de «${picked.name}» (${productCodes(picked)}) al recibir la compra.` : "Una línea manual puede crearse como producto al cargar la compra."}
      </p>
    </form>
  );
}
