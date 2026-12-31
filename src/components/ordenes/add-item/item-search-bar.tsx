"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { useQuery as useLiveQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { ConfirmDeleteButton } from "@/components/ui/confirm-delete-button";
import { Input } from "@/components/ui/input";
import { InsetPanel } from "@/components/ordenes/inset-panel";
import { useDebounce } from "@/hooks/use-debounce";
import { CloseIcon, PlusIcon, SearchIcon } from "@/components/icons";
import { StockText } from "@/components/inventario/stock-text";
import { ItemKindIcon, type ItemKind } from "./item-kind";
import { ManualItemForm } from "./manual-item-form";
import { useAddActions } from "./use-add-actions";
import { useCommittedStock } from "./use-items-target";
import type { InventoryItem, ItemsTarget, OrderItem, ServiceItem } from "./types";
import * as money from "@convex/lib/money";

type Option = {
  key: string;
  group: "Repuestos" | "Servicios";
  kind: ItemKind;
  label: string;
  detail: string;
  /** Existencias, con color según el nivel; va entre el código y el resto del detalle. */
  stock?: { label: string; quantity: number; minQuantity?: number };
  /** Lo comprometido en otras órdenes. */
  note?: string;
  /** Sin IVA, como se guarda; en la lista se muestra con el IVA del documento. */
  price: number;
  disabled?: boolean;
  /** La nota merece atención (poco stock libre por lo comprometido en otras órdenes). */
  warn?: boolean;
  /** Línea ya presente en el documento (para mostrar el selector de cantidad). */
  inOrder?: OrderItem;
  add: () => void;
  adjust: (delta: number) => void;
};

const PAGE_SIZE = 20;
const MAX_LIMIT = 200;

type SearchResult<T> = { items: T[]; hasMore: boolean; partial: boolean; suggestions?: T[] };

/**
 * Barra de búsqueda de ítems. Con el campo vacío muestra `children` (la tabla de ítems);
 * al escribir, los resultados ocupan ese espacio. Se pueden añadir varios seguidos.
 */
export function ItemSearchBar({
  target,
  disabled,
  inputRef,
  children,
}: {
  target: ItemsTarget;
  disabled?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  children: React.ReactNode;
}) {
  const { orgId, items } = target;
  const { pricing, availableOf, addInventoryItem, addService, changeQuantity } = useAddActions(target);
  const [search, setSearch] = useState("");
  const term = useDebounce(search.trim(), 300);
  // La búsqueda va al servidor y se amplía de a poco con "Ver más": nunca se descarga el catálogo completo
  const [limit, setLimit] = useState(PAGE_SIZE);
  // Texto para el que se pidió revisar todo el catálogo; al escribir otra cosa se vuelve a la búsqueda rápida
  const [deepTerm, setDeepTerm] = useState("");
  const deep = term !== "" && deepTerm === term;
  const inventoryResult = useLiveQuery(
    api.inventory.searchForOrder,
    orgId && term ? { orgId, term, limit, deep } : "skip",
  ) as SearchResult<InventoryItem> | undefined;
  const servicesResult = useQuery(
    api.services.searchActive,
    orgId && term ? { orgId, term, limit } : "skip",
  ) as SearchResult<ServiceItem> | undefined;
  const inventory = inventoryResult?.items;
  const similar = inventoryResult?.suggestions;
  const committed = useCommittedStock(target, [...(inventory ?? []), ...(similar ?? [])].map((item) => item._id));
  const services = servicesResult?.items;
  const hasMore = Boolean(inventoryResult?.hasMore || servicesResult?.hasMore) && limit < MAX_LIMIT;
  const partial = Boolean(inventoryResult?.partial);
  const [activeIndex, setActiveIndex] = useState(0);
  const [manualDescription, setManualDescription] = useState<string | null>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const manualRef = useRef<HTMLDivElement | null>(null);
  const [view, setView] = useState<"list" | "search">("list");
  const searching = view === "search";
  const hasText = search.trim().length > 0;
  const pending = search.trim() !== term || (term !== "" && (inventory === undefined || services === undefined));
  const internalInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = inputRef ?? internalInputRef;

  const { options, suggestions } = useMemo<{ options: Option[]; suggestions: Option[] }>(() => {
    // Sin texto no se lista el catálogo: con muchos ítems sería inmanejable
    if (!term) return { options: [], suggestions: [] };
    const partOption = (item: InventoryItem): Option => {
        const available = availableOf(item);
        const noStock = pricing.isStockRestricted && available <= 0;
        const inOrder = items.find((i) => i.type === "part" && i.inventoryId === item._id);
        const other = committed.get(item._id);
        // Libre = lo que queda para esta orden después de lo que ya piden otras órdenes en Recepción
        const free = other ? available - other.quantity : null;
        const committedText = other
          ? ` · ${other.quantity} en ${other.orders === 1 ? "otra orden" : `${other.orders} órdenes`}${
              Number.isFinite(free) && free !== null ? ` · Libre ${free}` : ""
            }`
          : "";
        return {
          key: `part:${item._id}`,
          group: "Repuestos",
          kind: "inventory",
          label: item.name,
          detail: item.sku || item.code,
          stock: { label: pricing.isStockRestricted ? "Disponible" : "Stock", quantity: pricing.isStockRestricted ? available : item.quantity, minQuantity: item.minQuantity },
          note: committedText,
          warn: free !== null && Number.isFinite(free) && free <= 0,
          price: item.salePrice,
          disabled: noStock,
          inOrder,
          add: () => addInventoryItem(item),
          adjust: (delta) => inOrder && changeQuantity(inOrder, delta, item),
        };
      };
    const svc = (services ?? [])
      .map<Option>((service) => {
        const inOrder = items.find((i) => i.type !== "part" && !i.inventoryId && i.description === service.name);
        return {
          key: `service:${service._id}`,
          group: "Servicios",
          kind: "service",
          label: service.name,
          detail: `${service.billingType === "unit" ? "Por unidad" : "Por hora"}${service.description ? ` · ${service.description}` : ""}`,
          price: service.salePrice,
          inOrder,
          add: () => addService(service),
          adjust: (delta) => inOrder && changeQuantity(inOrder, delta),
        };
      });
    return { options: [...(inventory ?? []).map(partOption), ...svc], suggestions: (similar ?? []).map(partOption) };
    // Las acciones se recrean en cada render; el listado solo depende de los datos
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inventory, similar, services, term, items, pricing.isStockRestricted, committed]);

  // El ítem manual va arriba de los resultados (fila -1); al escribir queda marcado el primer resultado
  const first = hasText ? -1 : 0;
  const active = options.length === 0 ? first : Math.max(first, Math.min(activeIndex, options.length - 1));

  useEffect(() => {
    (active < 0 ? manualRef.current : rowRefs.current[active])?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const clear = () => {
    setSearch("");
    setLimit(PAGE_SIZE);
    setActiveIndex(0);
    setManualDescription(null);
  };

  const showList = () => {
    setManualDescription(null);
    setView("list");
  };

  const showSearch = () => {
    setView("search");
    searchInputRef.current?.focus();
  };

  const activate = (index: number) => {
    if (index === -1) return setManualDescription(search.trim());
    const option = options[index];
    if (option && !option.disabled) option.add();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex(Math.min(active + 1, options.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex(Math.max(active - 1, first));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (searching) activate(active);
    } else if (e.key === "Escape" && searching) {
      e.preventDefault();
      e.stopPropagation();
      if (hasText) clear();
      else showList();
    }
  };

  /** Con `index` nulo (recomendaciones) la fila solo se elige tocándola: ni flechas ni Enter llegan a ella. */
  const renderOption = (option: Option, index: number | null) => (
    <div
      key={option.key}
      ref={(el) => {
        if (index !== null) rowRefs.current[index] = el;
      }}
      role="button"
      tabIndex={-1}
      aria-disabled={option.disabled}
      onMouseEnter={() => index !== null && setActiveIndex(index)}
      onClick={() => !option.disabled && option.add()}
      className={`flex items-center justify-between gap-3 border-b px-3 py-2 last:border-b-0 ${
        option.disabled ? "cursor-not-allowed opacity-50" : index === null ? "cursor-pointer hover:bg-accent" : "cursor-pointer"
      } ${index === active ? "bg-accent" : ""}`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-foreground/10">
          <ItemKindIcon kind={option.kind} className="text-foreground/70" />
        </span>
        <div className="min-w-0">
          <span className="line-clamp-2 break-words text-sm font-medium">{option.label}</span>
          <span className="block text-xs break-words text-muted-foreground">
            {option.detail}
            {option.stock && <> · <StockText {...option.stock} /></>}
            {option.note && <span className={option.warn ? "text-warning-foreground" : undefined}>{option.note}</span>}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span className="flex flex-col items-end leading-tight">
          <span className="text-sm font-semibold tabular-nums">{money.format(money.withTax(option.price, pricing.taxRate).total)}</span>
          <span className="text-2xs text-muted-foreground">con IVA</span>
        </span>
        {option.inOrder ? (
          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {option.inOrder.quantity > 1 ? (
              <Button type="button" variant="outline" size="icon-xs" aria-label={`Quitar una unidad de ${option.label}`} onClick={() => option.adjust(-1)}>
                −
              </Button>
            ) : (
              // Con una sola unidad, restar lo saca de la lista: pide confirmación
              <ConfirmDeleteButton variant="outline" size="icon-xs" className="text-foreground" label={`Quitar ${option.label}`} onConfirm={() => option.adjust(-1)}>
                −
              </ConfirmDeleteButton>
            )}
            <span className="min-w-6 text-center text-sm font-medium tabular-nums">{option.inOrder.quantity}</span>
            <Button type="button" variant="outline" size="icon-xs" aria-label={`Añadir una unidad de ${option.label}`} onClick={() => option.adjust(1)} disabled={option.disabled}>
              +
            </Button>
          </div>
        ) : (
          <span aria-hidden="true" className="flex size-6 items-center justify-center rounded-full border text-muted-foreground">
            <PlusIcon className="size-3.5" />
          </span>
        )}
      </div>
    </div>
  );

  const groupOf = (group: Option["group"]) => options.map((option, index) => ({ option, index })).filter((entry) => entry.option.group === group);

  return (
    <div className="space-y-2">
      {/* Fija arriba: al desplazar el panel solo se mueve la lista */}
      <div className="sticky top-0 z-20 -mx-6 -mt-2 flex items-center gap-2 bg-popover px-6 py-2">
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            type="search"
            value={search}
            disabled={disabled}
            autoComplete="off"
            className="pl-9"
            placeholder="Buscar repuesto o servicio, o escribe para añadir un ítem manual…"
            onChange={(e) => {
              setSearch(e.target.value);
              setActiveIndex(0);
              setManualDescription(null);
              setView("search");
            }}
            onKeyDown={handleKeyDown}
          />
          {hasText && (
            <Button type="button" variant="ghost" size="icon-xs" aria-label="Limpiar búsqueda" className="absolute right-1.5 top-1/2 z-10 -translate-y-1/2 text-muted-foreground" onClick={clear}>
              <CloseIcon className="size-4" />
            </Button>
          )}
        </div>
        {searching ? (
          <Button type="button" variant="outline" onClick={showList} disabled={disabled}>
            Ver lista
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={showSearch} disabled={disabled}>
            Buscar
          </Button>
        )}
      </div>

      {!searching ? (
        children
      ) : manualDescription !== null ? (
        <InsetPanel className="space-y-3 p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Ítem manual</span>
            <Button type="button" variant="ghost" size="xs" onClick={() => setManualDescription(null)}>
              Volver a resultados
            </Button>
          </div>
          <ManualItemForm key={manualDescription} target={target} initialDescription={manualDescription} onDone={() => { clear(); setView("list"); }} />
        </InsetPanel>
      ) : (
        <div className="space-y-3">
          {hasText && <InsetPanel className="overflow-hidden border-info/24 bg-info/8">
            <div
              ref={manualRef}
              role="button"
              tabIndex={-1}
              onMouseEnter={() => setActiveIndex(-1)}
              onClick={() => activate(-1)}
              className={`flex cursor-pointer items-center gap-3 px-3 py-2 text-sm font-medium text-info-foreground ${active === -1 ? "bg-info/12" : ""}`}
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-info/16">
                <ItemKindIcon kind="manual" className="text-info-foreground" />
              </span>
              Añadir «{search.trim()}» como ítem manual
            </div>
          </InsetPanel>}
          {(["Repuestos", "Servicios"] as const).map((group) => {
            const entries = groupOf(group);
            if (!entries.length) return null;
            return (
              <div key={group} className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group}</p>
                <InsetPanel className="overflow-hidden">{entries.map(({ option, index }) => renderOption(option, index))}</InsetPanel>
              </div>
            );
          })}
          {!hasText && <p className="py-2 text-sm text-muted-foreground">Escribe el nombre o código de un repuesto o servicio para buscarlo.</p>}
          {hasText && pending && <p className="py-2 text-sm text-muted-foreground">Buscando…</p>}
          {hasText && !pending && options.length === 0 && <p className="py-2 text-sm text-muted-foreground">Sin resultados para «{search.trim()}».</p>}
          {hasText && !pending && suggestions.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Quizás buscabas este repuesto:</p>
              <InsetPanel className="overflow-hidden">{suggestions.map((option) => renderOption(option, null))}</InsetPanel>
            </div>
          )}
          {hasMore && (
            <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setLimit((current) => Math.min(current + PAGE_SIZE, MAX_LIMIT))}>
              Ver más resultados
            </Button>
          )}
          {hasText && !pending && partial && (
            <Button type="button" variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => setDeepTerm(term)}>
              Buscar en todo el catálogo
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
