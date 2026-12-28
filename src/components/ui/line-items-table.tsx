"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CardFrame } from "@/components/ui/card";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";

type BaseLineItem = {
  id: string;
  quantity: number;
  description: string;
  type?: "part" | "service" | "labor";
};

type Props<T extends BaseLineItem> = {
  items: T[];
  emptyMessage?: string;
  editable: boolean;
  onItemClick?: (item: T) => void;
  onRemoveItem?: (itemId: string) => void;
  onQuantitySubmit?: (itemId: string, quantity: number) => void | Promise<void>;
  onUnitPriceSubmit?: (itemId: string, unitPrice: number) => void | Promise<void>;
  showType?: boolean;
  quantityLabel?: string;
  priceLabel?: string;
  totalLabel?: string;
  getUnitPrice: (item: T) => number;
  getTotal: (item: T) => number;
  getPriceSuffix?: (item: T) => ReactNode;
  /** Contenido antes del precio unitario (p. ej. el icono del tipo de ítem). */
  getPricePrefix?: (item: T) => ReactNode;
  /** Etiqueta junto al nombre (p. ej. "Esperando repuesto"). */
  getDescriptionBadge?: (item: T) => ReactNode;
  className?: string;
  /** Si se pasa, precio y total se muestran con ese IVA (en %). La edición sigue siendo sin IVA. */
  vatRateOf?: (item: T) => number;
};

export function LineItemsTable<T extends BaseLineItem>({
  items,
  emptyMessage,
  editable,
  onItemClick,
  onRemoveItem,
  onQuantitySubmit,
  onUnitPriceSubmit,
  showType = false,
  quantityLabel = "Cant",
  priceLabel = "Precio",
  totalLabel = "Total",
  getUnitPrice,
  getTotal,
  getPriceSuffix,
  getPricePrefix,
  getDescriptionBadge,
  className,
  vatRateOf,
}: Props<T>) {
  const shown = (item: T, amount: number) => (vatRateOf ? money.withTax(amount, vatRateOf(item)).total : amount);
  const [editingCell, setEditingCell] = useState<{ id: string; field: "quantity" | "unitPrice" } | null>(null);
  const [draftQuantity, setDraftQuantity] = useState("");
  const [draftUnitPrice, setDraftUnitPrice] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const priceInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editingCell || editingCell.field !== "quantity") return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editingCell]);

  useEffect(() => {
    if (!editingCell || editingCell.field !== "unitPrice") return;
    priceInputRef.current?.focus();
    priceInputRef.current?.select();
  }, [editingCell]);

  if (items.length === 0) {
    return emptyMessage ? (
      <p className="rounded-lg border border-dashed bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </p>
    ) : null;
  }

  return (
    <CardFrame className={className}>
      {/* table-fixed: las columnas miden lo mismo en todas las tablas, así dos listas seguidas quedan alineadas */}
      <Table variant="card" className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="w-14 pl-3 pr-2 text-right max-sm:w-10 max-sm:pl-1">{quantityLabel}</TableHead>
            <TableHead>Descripción</TableHead>
            <TableHead className="w-36 text-right max-sm:hidden">{priceLabel}</TableHead>
            <TableHead className="w-28 text-right max-sm:w-20">{totalLabel}</TableHead>
            <TableHead className="w-[50px] max-sm:w-11" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow
              key={item.id}
              className={cn(
                "transition-colors",
                editable && "cursor-pointer hover:bg-muted/50",
                !editable && "cursor-default",
              )}
              onClick={() => {
                if (!editable) return;
                onItemClick?.(item);
              }}
            >
              <TableCell
                className="w-14 pl-3 pr-2 text-right font-medium text-muted-foreground max-sm:w-10 max-sm:pl-1"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!editable || !onQuantitySubmit) return;
                  setEditingCell({ id: item.id, field: "quantity" });
                  setDraftQuantity(String(item.quantity));
                }}
              >
                {editable && onQuantitySubmit && editingCell?.id === item.id && editingCell.field === "quantity" ? (
                  <input
                    ref={inputRef}
                    type="number"
                    min="0"
                    step="any"
                    value={draftQuantity}
                    onChange={(e) => setDraftQuantity(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={async (e) => {
                      if (e.key === "Escape") {
                        setEditingCell(null);
                        return;
                      }
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      const nextQuantity = Number(draftQuantity);
                      if (!Number.isFinite(nextQuantity) || nextQuantity < 0) return;
                      await onQuantitySubmit(item.id, nextQuantity);
                      setEditingCell(null);
                    }}
                    onBlur={() => setEditingCell(null)}
                    className="h-7 w-full rounded border border-input bg-background px-2 text-right text-sm outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                ) : (
                  item.quantity
                )}
              </TableCell>
              <TableCell className="whitespace-normal break-words font-medium">
                <div className="flex flex-col">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-snug">
                    {item.description}
                    {getDescriptionBadge?.(item)}
                  </span>
                  {/* En el teléfono no cabe la columna de precio: va bajo el nombre */}
                  <span className="mt-1 text-xs font-normal text-muted-foreground sm:hidden">
                    {money.format(shown(item, getUnitPrice(item)))} c/u
                  </span>
                  {showType && item.type ? (
                    <span className="text-xs text-muted-foreground">
                      {item.type === "part" ? "Inventario" : "Servicios"}
                    </span>
                  ) : null}
                </div>
              </TableCell>
              <TableCell
                className="text-right text-muted-foreground max-sm:hidden"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!editable || !onUnitPriceSubmit) return;
                  setEditingCell({ id: item.id, field: "unitPrice" });
                  setDraftUnitPrice(String(getUnitPrice(item)));
                }}
              >
                {getPricePrefix && !(editingCell?.id === item.id && editingCell.field === "unitPrice") ? (
                  <span className="mr-2 inline-flex align-middle">{getPricePrefix(item)}</span>
                ) : null}
                {editable && onUnitPriceSubmit && editingCell?.id === item.id && editingCell.field === "unitPrice" ? (
                  <input
                    ref={priceInputRef}
                    type="number"
                    min="0"
                    step="0.01"
                    value={draftUnitPrice}
                    onChange={(e) => setDraftUnitPrice(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={async (e) => {
                      if (e.key === "Escape") {
                        setEditingCell(null);
                        return;
                      }
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      const nextUnitPrice = Number(draftUnitPrice);
                      if (!Number.isFinite(nextUnitPrice) || nextUnitPrice < 0) return;
                      await onUnitPriceSubmit(item.id, nextUnitPrice);
                      setEditingCell(null);
                    }}
                    onBlur={() => setEditingCell(null)}
                    className="h-7 w-full rounded border border-input bg-background px-2 text-right text-sm outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                ) : (
                  money.format(shown(item, getUnitPrice(item)))
                )}
                {vatRateOf && editingCell?.id === item.id && editingCell.field === "unitPrice" ? (
                  <span className="mt-1 block text-2xs">Se escribe sin IVA</span>
                ) : null}
                {getPriceSuffix ? <span className="ml-1">{getPriceSuffix(item)}</span> : null}
              </TableCell>
              <TableCell className="text-right font-semibold">
                {money.format(shown(item, getTotal(item)))}
                {vatRateOf ? (
                  <span className="mt-1 block text-2xs font-normal text-muted-foreground">
                    IVA {money.format(money.percent(getTotal(item), vatRateOf(item)))}
                  </span>
                ) : null}
              </TableCell>
              <TableCell className="text-right max-sm:px-1!">
                {editable && onRemoveItem ? (
                  <ConfirmDeleteButton label={`Eliminar ${item.description}`} onConfirm={() => onRemoveItem(item.id)} />
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </CardFrame>
  );
}
