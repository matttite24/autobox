"use client";

import { useRef, useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { useDebounce } from "@/hooks/use-debounce";
import { useHeavyQuery, useStableQuery } from "@/hooks/use-stable-query";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InventoryDetails } from "@/components/inventario/inventory-details";
import { InventoryForm } from "@/components/inventario/inventory-form";
import { autoCode, CodeInput, ProductCode, productCodes } from "@/components/compras/code-input";
import { CloseIcon, EyeIcon, PlusIcon, SearchIcon } from "@/components/icons";
import * as money from "@convex/lib/money";

type Purchase = Doc<"purchases">;
type Line = Purchase["items"][number];

/**
 * Líneas de la compra con su código. En borrador, cada línea se enlaza a un producto existente
 * o se crea desde aquí; el costo y la cantidad se editan en la misma tabla.
 */
export function PurchaseLinesTable({ purchase, editable, onChange }: { purchase: Purchase; editable: boolean; onChange: (items: Line[]) => Promise<void> }) {
  const items = purchase.items;
  const ids = items.flatMap((line) => (line.inventoryId ? [line.inventoryId] : []));
  const products = useStableQuery(api.inventory.byIds, ids.length ? { orgId: purchase.orgId, ids } : "skip");
  const byId = new Map((products ?? []).map((p) => [p._id, p]));
  const [creating, setCreating] = useState<{ line: Line; sku: string; open: boolean } | null>(null);

  // Ficha del producto de una línea; editarlo se hace sin salir de la compra
  const [viewing, setViewing] = useState<{ id: Id<"inventory">; open: boolean } | null>(null);
  const [editing, setEditing] = useState<Id<"inventory"> | null>(null);
  const viewed = viewing ? byId.get(viewing.id) : undefined;
  const edited = editing ? byId.get(editing) : undefined;

  // Lo recién escrito: «Crear producto» se puede pulsar antes de que el guardado vuelva del servidor
  const typed = useRef<Record<string, string>>({});

  const patch = (id: string, changes: Partial<Line>) =>
    onChange(items.map((line) => {
      if (line.id !== id) return line;
      const next = { ...line, ...changes };
      return { ...next, total: money.mul(next.unitCost, next.quantity) };
    }));

  return (
    <>
      {/* Con ancho es una tabla; sin él (teléfono), cada producto se apila en su propia ficha */}
      <div className="@container rounded-xl border bg-card">
        <Table className="@max-2xl:block">
          <TableHeader className="@max-2xl:hidden">
            <TableRow>
              <TableHead className="w-44 @5xl:w-60">Código</TableHead>
              <TableHead>Producto</TableHead>
              <TableHead className="w-20 text-right">Cant.</TableHead>
              <TableHead className="w-24 text-right">Costo</TableHead>
              <TableHead className="w-24 text-right">Total</TableHead>
              {editable && <TableHead className="w-12" />}
            </TableRow>
          </TableHeader>
          <TableBody className="@max-2xl:block">
            {items.map((line) => {
              const product = line.inventoryId ? byId.get(line.inventoryId) : undefined;
              const code = product ? product.sku || product.code : line.code;
              return (
                <TableRow key={line.id} className="@max-2xl:grid @max-2xl:grid-cols-[1fr_1fr_1fr_auto] @max-2xl:p-2">
                  <TableCell className="whitespace-normal break-all align-top font-mono text-xs @max-2xl:order-2 @max-2xl:col-span-4">
                    {editable && !line.inventoryId ? (
                      <LineCode key={line.code ?? ""} label={`Código de ${line.description}`} value={line.code ?? ""} onCommit={(value) => { typed.current[line.id] = value.trim(); return patch(line.id, { code: value.trim() || undefined }); }} />
                    ) : editable && product ? (
                      <ProductCode product={product} label={`Código de ${product.name}`} />
                    ) : (
                      <span className="inline-block py-1.5">{code || "—"}</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-normal break-words align-top @max-2xl:order-1 @max-2xl:col-span-4">
                    <span className="block font-medium">{product?.name ?? line.description}</span>
                    {product && product.name !== line.description && <span className="block text-xs text-muted-foreground">En la factura: {line.description}</span>}
                    {(editable || product) && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {editable && <ProductPicker orgId={purchase.orgId} linked={Boolean(line.inventoryId)} onPick={(id) => patch(line.id, { inventoryId: id })} />}
                        {product && (
                          <Button type="button" size="xs" variant="ghost" onClick={() => setViewing({ id: product._id, open: true })}>
                            <EyeIcon className="size-3.5" />
                            Ver detalles
                          </Button>
                        )}
                        {editable && !line.inventoryId && (
                          <Button type="button" size="xs" variant="outline" onClick={() => setCreating({ line, sku: (typed.current[line.id] ?? line.code) || autoCode(), open: true })}>
                            <PlusIcon className="size-3.5" />
                            Crear producto
                          </Button>
                        )}
                      </div>
                    )}
                    {editable && line.inventoryId && products && !product && <span className="mt-1 block text-xs font-medium text-warning-foreground">Su producto ya no existe: cámbialo o quítalo.</span>}
                    {!editable && !line.inventoryId && <span className="block text-xs text-muted-foreground">No entra al inventario</span>}
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums @max-2xl:order-3 @max-2xl:text-left">
                    <span className="block text-left text-xs font-normal text-muted-foreground @2xl:hidden">Cant.</span>
                    {editable ? (
                      <CellInput key={line.quantity} type="number" label={`Cantidad de ${line.description}`} value={String(line.quantity)} className="text-right" onCommit={(value) => (Number(value) > 0 ? patch(line.id, { quantity: Number(value) }) : undefined)} />
                    ) : (
                      line.quantity
                    )}
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums @max-2xl:order-4 @max-2xl:text-left">
                    <span className="block text-left text-xs font-normal text-muted-foreground @2xl:hidden">Costo</span>
                    {editable ? (
                      <CellInput key={line.unitCost} type="number" label={`Costo de ${line.description}`} value={String(line.unitCost)} className="text-right" onCommit={(value) => (value !== "" && Number(value) >= 0 ? patch(line.id, { unitCost: Number(value) }) : undefined)} />
                    ) : (
                      money.format(line.unitCost)
                    )}
                  </TableCell>
                  <TableCell className="text-right align-top font-semibold tabular-nums @max-2xl:order-5 @max-2xl:text-left"><span className="block text-left text-xs font-normal text-muted-foreground @2xl:hidden">Total</span><span className="inline-block py-1.5">{money.format(line.total)}</span></TableCell>
                  {editable && (
                    <TableCell className="text-right align-top @max-2xl:order-6 @max-2xl:self-end">
                      <ConfirmDeleteButton label={`Eliminar ${line.description}`} onConfirm={() => onChange(items.filter((other) => other.id !== line.id))} />
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {/* Siempre montado: así el cajón anima al abrir y al cerrar */}
      <InventoryDetails
        item={viewed ?? null}
        open={Boolean(viewing?.open)}
        onOpenChange={(open) => setViewing((current) => current && { ...current, open })}
        onEdit={(item) => { setViewing((current) => current && { ...current, open: false }); setEditing(item._id); }}
      />
      {edited && <InventoryForm key={edited._id} item={edited} mode="edit" open onOpenChange={(open) => !open && setEditing(null)} />}

      {creating && (
        <InventoryForm
          key={creating.line.id}
          open={creating.open}
          onOpenChange={(open) => setCreating((current) => current && { ...current, open })}
          stockFromPurchase
          defaults={{
            name: creating.line.description,
            sku: creating.sku,
            costPrice: creating.line.unitCost,
            quantity: 0,
            supplierIds: [purchase.supplierId],
            supplier: purchase.supplierName,
          }}
          onCreated={(id) => patch(creating.line.id, { inventoryId: id })}
        />
      )}
    </>
  );
}

function LineCode({ label, value, onCommit }: { label: string; value: string; onCommit: (value: string) => unknown }) {
  const [draft, setDraft] = useState(value);
  return <CodeInput label={label} value={draft} onChange={setDraft} onCommit={(next) => next !== value && void onCommit(next)} />;
}

/** Celda editable: guarda al salir o con Enter; Escape la deja como estaba. */
function CellInput({ label, value, onCommit, type, className }: { label: string; value: string; onCommit: (value: string) => unknown; type?: "number"; className?: string }) {
  const [draft, setDraft] = useState(value);
  return (
    <Input
      size="sm"
      type={type}
      min={type ? 0 : undefined}
      step={type ? "any" : undefined}
      aria-label={label}
      className={className}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setDraft(value);
      }}
      onBlur={() => {
        if (draft !== value) void onCommit(draft);
      }}
    />
  );
}

function ProductPicker({ orgId, linked, onPick }: { orgId: Id<"organizations">; linked: boolean; onPick: (id: Id<"inventory"> | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const term = useDebounce(search.trim());
  const recent = useQuery(api.inventory.list, open && !term ? { orgId, limit: 8 } : "skip");
  const [deepTerm, setDeepTerm] = useState("");
  const found = useHeavyQuery(api.inventory.searchForOrder, open && term ? { orgId, term, limit: 8, deep: deepTerm === term } : "skip");
  const matches = (term ? found : recent)?.items ?? [];
  const similar = term && matches.length === 0 ? (found?.suggestions ?? []) : [];
  const choose = (id: Id<"inventory"> | undefined) => { onPick(id); setOpen(false); setSearch(""); };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button type="button" size="xs" variant={linked ? "ghost" : "outline"}>
            <SearchIcon className="size-3.5" />
            {linked ? "Cambiar" : "Elegir producto"}
          </Button>
        }
      />
      <PopoverContent className="w-80 p-2" align="start">
        <div className="relative">
          <Input autoFocus className="*:data-[slot=input]:pe-9" placeholder="Buscar por nombre, código o N° de parte" aria-label="Buscar producto" value={search} onChange={(e) => setSearch(e.target.value)} />
          {search && (
            <Button type="button" variant="ghost" size="icon-xs" className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-label="Limpiar búsqueda" onClick={(e) => { setSearch(""); e.currentTarget.parentElement?.querySelector("input")?.focus(); }}>
              <CloseIcon className="size-4" />
            </Button>
          )}
        </div>
        <ul className="mt-2 max-h-64 overflow-y-auto" role="listbox">
          {matches.length === 0 && (
            <li className="px-2 py-3 text-center text-sm text-muted-foreground">{similar.length ? "Sin resultados. Quizás buscabas:" : "Sin resultados"}</li>
          )}
          {[...matches, ...similar].map((item) => (
            <li key={item._id}>
              <button type="button" role="option" aria-selected={false} onClick={() => choose(item._id)} className="block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent">
                <span className="block truncate">{item.name}</span>
                <span className="block truncate font-mono text-xs text-muted-foreground">{productCodes(item)}</span>
              </button>
            </li>
          ))}
        </ul>
        {term && found?.partial && (
          <Button type="button" variant="ghost" size="sm" className="mt-1 w-full text-muted-foreground" onClick={() => setDeepTerm(term)}>
            Buscar en todo el catálogo
          </Button>
        )}
        {linked && (
          <Button type="button" variant="ghost" size="sm" className="mt-1 w-full" onClick={() => choose(undefined)}>Quitar el producto</Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
