"use client";

import { STOCK_TOUR } from "@/lib/tours";
import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { usePeople } from "@/hooks/use-people";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toastManager } from "@/components/ui/toast";
import { CategorySidebar } from "@/components/inventario/category-sidebar";
import { usePageSize } from "@/hooks/use-page-size";
import { PaginationBar } from "@/components/pagination-bar";
import { AppHeader } from "@/components/app-header";
import { FilterChips } from "@/components/list-toolbar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchSelect } from "@/components/ui/search-select";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "@/components/ui/menu";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "@/components/ui/alert-dialog";
import { AlertCircleIcon, CloseIcon, TrashIcon, MoreHorizontalIcon, PackageIcon, PencilIcon, PlusIcon, SlidersIcon, HistoryIcon } from "@/components/icons";
import { Checkbox } from "@/components/ui/checkbox";
import { useOrg } from "@/components/providers/org-provider";
import { InventoryForm, type InventoryDoc } from "@/components/inventario/inventory-form";
import { InventoryDetails } from "@/components/inventario/inventory-details";
import { ImportInventoryDialog } from "@/components/inventario/import-inventory-dialog";
import { AdjustmentDialog, type AdjustableItem } from "@/components/inventario/adjustment-dialog";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { stockLevel } from "@convex/lib/stockLevel";
import { useNewShortcut } from "@/hooks/use-new-shortcut";
import { useDebounce } from "@/hooks/use-debounce";
import { useHeavyQuery } from "@/hooks/use-stable-query";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";

type SmartFilter = "sin-stock" | "bajo-stock" | "inactivos" | "sin-costo" | "sin-proveedor" | "nuevos";

const QUICK_FILTERS = [
  { value: "all", label: "Todos los productos" },
  { value: "filter:sin-stock", label: "Sin stock", dot: "bg-destructive" },
  { value: "filter:bajo-stock", label: "Bajo stock", dot: "bg-warning" },
  { value: "filter:sin-proveedor", label: "Sin proveedor" },
  { value: "filter:sin-costo", label: "Sin costo" },
  { value: "filter:nuevos", label: "Recientes" },
  { value: "filter:inactivos", label: "Inactivos" },
];

const snapshot = (i: Pick<InventoryDoc, "_id" | "name" | "sku" | "code" | "quantity">): AdjustableItem => ({
  _id: i._id,
  name: i.name,
  sku: i.sku,
  code: i.code ?? "",
  quantity: i.quantity,
});

export default function InventarioPage() {
  const { orgId, isManager } = useOrg();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebounce(searchTerm, 350);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [supplierFilter, setSupplierFilter] = useState<Id<"clients"> | "all">("all");
  const [selectedItem, setSelectedItem] = useState<InventoryDoc | null>(null);
  const [editing, setEditing] = useState<InventoryDoc | null>(null);
  const [toDelete, setToDelete] = useState<InventoryDoc | null>(null);
  const [newFormOpen, setNewFormOpen] = useState(() => searchParams.get("new") === "1");

  // Selección para ajustes de inventario: se guarda la foto del producto (no solo el id) para que sobreviva a
  // cambios de página y de filtro. `adjustTarget` es el ajuste de un solo producto desde su ficha o su menú.
  const [selected, setSelected] = useState<Map<Id<"inventory">, AdjustableItem>>(new Map());
  const [adjustTarget, setAdjustTarget] = useState<AdjustableItem[] | null>(null);

  const categories = useQuery(api.categories.list, orgId ? { orgId } : "skip");
  const suppliers = usePeople(orgId, { role: "Proveedor" });

  const isSmartFilter = categoryFilter.startsWith("filter:");

  // Búsqueda, filtros y paginación se resuelven en el servidor: solo baja la página que se ve
  const [pageSize] = usePageSize(20);
  const pageKey = JSON.stringify([debouncedSearchTerm, categoryFilter, supplierFilter, pageSize]);
  const [pageState, setPageState] = useState({ key: pageKey, page: 1 });
  if (pageState.key !== pageKey) setPageState({ key: pageKey, page: 1 });
  const page = pageState.key === pageKey ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ key: pageKey, page: next });
  // Texto para el que se pidió revisar todo el catálogo
  const [deepTerm, setDeepTerm] = useState("");
  const deep = Boolean(debouncedSearchTerm) && deepTerm === debouncedSearchTerm;
  const result = useHeavyQuery(
    api.inventory.list,
    orgId
      ? {
          limit: pageSize,
          offset: (page - 1) * pageSize,
          orgId,
          categoryId: !isSmartFilter && categoryFilter !== "all" ? (categoryFilter as Id<"categories">) : undefined,
          supplierId: supplierFilter !== "all" ? supplierFilter : undefined,
          searchTerm: debouncedSearchTerm,
          deep,
          filter: isSmartFilter ? (categoryFilter.slice("filter:".length) as SmartFilter) : undefined,
        }
      : "skip",
  );

  // La primera vez se cuentan los productos; desde entonces la lista lee solo la página que se ve
  const ensureCount = useMutation(api.inventory.ensureCount);
  const needsCount = result?.counted === false;
  useEffect(() => {
    if (needsCount && orgId) void ensureCount({ orgId }).catch(() => {});
  }, [needsCount, orgId, ensureCount]);

  const items = result?.items;
  const suggestions = result?.suggestions ?? [];
  const total = result?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // Si la lista se acortó (p. ej. al eliminar), la página pedida puede quedar fuera
  if (result && page > totalPages) setPage(totalPages);
  const supplierMap = new Map(suppliers?.map((s) => [s._id, s.name]) ?? []);
  const categoryMap = new Map(categories?.map((c) => [c._id, c.name]) ?? []);

  const itemIdParam = searchParams.get("itemId") as Id<"inventory"> | null;
  const fromUrl = useQuery(api.inventory.byIds, orgId && itemIdParam ? { orgId, ids: [itemIdParam] } : "skip");
  const itemFromUrl = fromUrl?.[0];
  // La ficha sigue los cambios de stock y precio mientras está abierta
  const liveSelected = useQuery(api.inventory.byIds, orgId && selectedItem ? { orgId, ids: [selectedItem._id] } : "skip");
  const openItem = selectedItem ? ((liveSelected?.[0] as InventoryDoc | undefined) ?? selectedItem) : null;

  useEffect(() => {
    if (searchParams.get("new") === "1") {
      queueMicrotask(() => setNewFormOpen(true));
      router.replace("/inventario", { scroll: false });
    }
  }, [searchParams, router]);

  useNewShortcut(() => setNewFormOpen(true));

  useEffect(() => {
    if (!itemFromUrl || selectedItem) return;
    queueMicrotask(() => setSelectedItem(itemFromUrl as InventoryDoc));
    router.replace("/inventario", { scroll: false });
  }, [itemFromUrl, selectedItem, router]);

  const removeItem = useMutation(api.inventory.remove);

  const toggleSelected = (item: InventoryDoc) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(item._id)) next.delete(item._id);
      else next.set(item._id, snapshot(item));
      return next;
    });
  };

  const pageItems = (items ?? []) as InventoryDoc[];
  const allPageSelected = pageItems.length > 0 && pageItems.every((i) => selected.has(i._id));

  const togglePageSelected = () => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (allPageSelected) for (const i of pageItems) next.delete(i._id);
      else for (const i of pageItems) next.set(i._id, snapshot(i));
      return next;
    });
  };

  const handleDelete = async (item: InventoryDoc) => {
    try {
      await removeItem({ id: item._id });
      toastManager.add({ type: "success", title: "Producto eliminado", description: item.name });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo eliminar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const filtering = Boolean(debouncedSearchTerm.trim() || categoryFilter !== "all" || supplierFilter !== "all");
  const clearFilters = () => {
    setSearchTerm("");
    setCategoryFilter("all");
    setSupplierFilter("all");
  };

  if (!orgId) return null;

  return (
    <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
      <AppHeader tour={STOCK_TOUR}
        title="Almacén"
        mobileTitle="Almacén"
        stacked
        search={{ value: searchTerm, onChange: setSearchTerm, placeholder: "Buscar productos..." }}
        filtersActive={filtering}
        onClearFilters={clearFilters}
        filters={
          <FilterChips
            label="Filtros rápidos de productos"
            value={categoryFilter}
            onChange={setCategoryFilter}
            clearValue="all"
            options={QUICK_FILTERS.filter((option) => option.value !== "all")}
          />
        }
        view={
          <>
            <Button data-tour="ajustes-historial" variant="outline" size="icon" onClick={() => router.push("/inventario/ajustes")} title="Historial de ajustes" aria-label="Historial de ajustes">
              <HistoryIcon className="size-4" />
            </Button>
            <ImportInventoryDialog orgId={orgId} />
            <Button data-tour="producto-nuevo" size="sm" className="shrink-0 gap-2" onClick={() => setNewFormOpen(true)} aria-label="Nuevo producto">
              <PlusIcon className="size-4" />
              <span className="hidden sm:inline">Nuevo Producto</span>
            </Button>
          </>
        }
      >
      </AppHeader>

      <main data-tour="lista" className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <div className="flex flex-1 min-h-0">
          <div className="hidden shrink-0 overflow-y-auto border-r py-4 pl-6 pr-4 md:block">
            <CategorySidebar
              selectedCategoryId={categoryFilter}
              supplierFilter={supplierFilter}
              suppliers={suppliers ?? []}
              categories={categories ?? []}
              onSelectCategory={setCategoryFilter}
              onSelectSupplier={setSupplierFilter}
            />
          </div>

          <div className="flex min-w-0 flex-1 flex-col overflow-y-auto pb-6">
            {/* En pantallas estrechas el panel lateral no cabe: los filtros pasan a un selector */}
            <div className="grid gap-2 p-4 md:hidden">
              <SearchSelect
                label="Filtrar productos"
                value={categoryFilter}
                onChange={setCategoryFilter}
                options={[...QUICK_FILTERS, ...(categories ?? []).map((c) => ({ value: c._id as string, label: c.name }))]}
              />
              <SearchSelect
                label="Filtrar por proveedor"
                value={supplierFilter}
                onChange={(next) => setSupplierFilter(next as Id<"clients"> | "all")}
                options={[{ value: "all", label: "Todos los proveedores" }, ...(suppliers ?? []).map((s) => ({ value: s._id as string, label: s.name }))]}
              />
            </div>

            <Table>
              <TableHeader className="[&_th]:bg-muted/72 [&_th]:font-semibold [&_th]:text-foreground/80 [&_th:first-child]:pl-3 [&_th:last-child]:pr-3 sm:[&_th:first-child]:pl-6 sm:[&_th:last-child]:pr-6">
                <TableRow>
                  <TableHead className="w-10">
                    <label className="-m-2.5 flex cursor-pointer items-center justify-center p-2.5">
                      <Checkbox
                        aria-label="Seleccionar página para ajuste"
                        checked={allPageSelected}
                        indeterminate={!allPageSelected && pageItems.some((i) => selected.has(i._id))}
                        onCheckedChange={togglePageSelected}
                      />
                    </label>
                  </TableHead>
                  <TableHead className="hidden sm:table-cell">SKU</TableHead>
                  <TableHead className="w-full">Producto</TableHead>
                  <TableHead className="hidden lg:table-cell">Categoría</TableHead>
                  <TableHead className="text-right">Precio</TableHead>
                  <TableHead className="text-center">Stock</TableHead>
                  <TableHead className="w-12"><span className="sr-only">Acciones</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="[&_td]:py-3 [&_td:first-child]:pl-3 [&_td:last-child]:pr-3 sm:[&_td:first-child]:pl-6 sm:[&_td:last-child]:pr-6">
                {items === undefined ? (
                  Array.from({ length: 8 }, (_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={7}><Skeleton className="h-4 w-full max-w-md" /></TableCell>
                    </TableRow>
                  ))
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                      <div className="flex flex-col items-center gap-2 py-6">
                        {filtering ? (
                          <>
                            <p>Sin coincidencias con los filtros actuales.</p>
                            {suggestions.length > 0 && (
                              <div className="flex w-full max-w-md flex-col gap-1 py-2">
                                <p className="font-medium text-foreground">Quizás buscabas:</p>
                                {suggestions.map((item) => (
                                  <Button key={item._id} type="button" variant="ghost" className="h-auto w-full justify-between gap-3 whitespace-normal py-2 text-left" onClick={() => setSelectedItem(item)}>
                                    <span className="min-w-0 break-words text-foreground">{item.name}</span>
                                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{item.sku ?? item.code}</span>
                                  </Button>
                                ))}
                              </div>
                            )}
                            <Button variant="outline" size="sm" onClick={clearFilters}>Limpiar filtros</Button>
                          </>
                        ) : (
                          <>
                            <PackageIcon className="size-8 opacity-30" />
                            <p>Aún no hay productos en el almacén.</p>
                            <Button variant="outline" size="sm" onClick={() => setNewFormOpen(true)}>Crear el primer producto</Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  pageItems.map((item) => {
                    const level = stockLevel(item);
                    const supplierNames = (item.supplierIds ?? []).map((sid) => supplierMap.get(sid) ?? "Proveedor eliminado");
                    return (
                      <TableRow key={item._id} className="cursor-pointer hover:bg-muted/40">
                        <TableCell className="relative z-10">
                          <label className="-m-2.5 flex cursor-pointer items-center justify-center p-2.5">
                            <Checkbox
                              aria-label={`Seleccionar ${item.name} para ajuste`}
                              checked={selected.has(item._id)}
                              onCheckedChange={() => toggleSelected(item)}
                            />
                          </label>
                        </TableCell>
                        <TableCell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">{item.sku ?? item.code}</TableCell>
                        {/* max-w-0: la columna toma el espacio libre y el texto se ajusta a él, sin ensanchar la tabla */}
                        <TableCell className="w-full max-w-0 whitespace-normal break-words leading-snug">
                          <div className="flex min-w-0 flex-col">
                            {/* El botón se estira sobre la fila: toda la fila abre la ficha y es operable con teclado */}
                            <button
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              aria-haspopup="dialog"
                              className="flex w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-sm text-left font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
                            >
                              <span className="min-w-0 wrap-anywhere">{item.name}</span>
                              {item.status === "Inactivo" && <Badge variant="secondary" size="sm">Inactivo</Badge>}
                            </button>
                            <span className="font-mono text-xs text-muted-foreground sm:hidden">{item.sku ?? item.code}</span>
                            {(item.brand || item.description) && <span className="truncate text-xs text-muted-foreground">{[item.brand, item.description].filter(Boolean).join(" · ")}</span>}
                          </div>
                        </TableCell>
                        <TableCell className="hidden lg:table-cell">
                          <div className="flex flex-col">
                            <span className="max-w-[12rem] truncate text-sm">{categoryMap.get(item.categoryId) ?? "Sin categoría"}</span>
                            {supplierNames.length > 0 && <span className="max-w-[12rem] truncate text-xs text-muted-foreground">{supplierNames.join(", ")}</span>}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{money.format(item.salePrice)}</TableCell>
                        <TableCell className="text-center">
                          {/* Solo se destaca lo que pide atención: sin stock o por debajo del mínimo */}
                          <div className="flex flex-col items-center leading-tight">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium tabular-nums",
                                level === "out" && "bg-destructive/10 text-destructive-foreground",
                                level === "low" && "bg-warning/10 text-warning-foreground",
                              )}
                            >
                              {level !== "ok" && <AlertCircleIcon className="size-3.5" aria-hidden="true" />}
                              {item.quantity}
                            </span>
                            <span className="mt-0.5 text-2xs text-muted-foreground">
                              {level === "out" ? "Sin stock" : level === "low" ? `Bajo · mín. ${item.minQuantity}` : item.minQuantity ? `mín. ${item.minQuantity}` : ""}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="relative z-10 text-right">
                          <Menu>
                            <MenuTrigger render={<Button type="button" variant="ghost" size="icon-sm" aria-label={`Más acciones de ${item.name}`} className="text-muted-foreground max-sm:size-11" />}>
                              <MoreHorizontalIcon className="size-4" />
                            </MenuTrigger>
                            <MenuPopup align="end" side="bottom">
                              <MenuItem onClick={() => setEditing(item)}><PencilIcon /> Editar</MenuItem>
                              <MenuItem onClick={() => setAdjustTarget([snapshot(item)])}><SlidersIcon /> Ajustar stock</MenuItem>
                              {isManager && <MenuItem variant="destructive" onClick={() => setToDelete(item)}><TrashIcon /> Eliminar</MenuItem>}
                            </MenuPopup>
                          </Menu>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex shrink-0 items-center gap-3 border-t bg-muted/40 px-6 py-3">
            <p className="text-sm">
              <span className="font-semibold">{selected.size}</span> {selected.size === 1 ? "producto seleccionado" : "productos seleccionados"}
            </p>
            <Button variant="ghost" size="sm" className="gap-1.5 text-xs text-muted-foreground" onClick={() => setSelected(new Map())}>
              <CloseIcon className="size-3.5" />
              Limpiar
            </Button>
            <Button size="sm" className="ml-auto gap-2" onClick={() => setAdjustTarget(Array.from(selected.values()))}>
              <SlidersIcon className="size-4" />
              Ajustar inventario ({selected.size})
            </Button>
          </div>
        )}
        {result?.partial && (
          <Button type="button" variant="ghost" size="sm" className="h-auto shrink-0 whitespace-normal py-1.5 text-muted-foreground" onClick={() => setDeepTerm(debouncedSearchTerm)}>
            {result.capped ? "Hay muchas coincidencias: se muestran las más cercanas. Buscar en todo el catálogo" : "Buscar en todo el catálogo"}
          </Button>
        )}
        <div className="border-t bg-background px-6 py-4 shrink-0">
          <PaginationBar page={page} totalPages={totalPages} onPageChange={setPage} total={total} pageSize={20} />
        </div>
      </main>

      <InventoryDetails
        item={openItem}
        open={!!selectedItem}
        onOpenChange={(open) => !open && setSelectedItem(null)}
        onEdit={(item) => { setSelectedItem(null); setEditing(item); }}
        onAdjust={(item) => { setSelectedItem(null); setAdjustTarget([snapshot(item)]); }}
      />
      <InventoryForm open={newFormOpen} onOpenChange={setNewFormOpen} />
      {/* Una sola instancia de edición para toda la lista; la clave reinicia el formulario al cambiar de producto */}
      {editing && (
        <InventoryForm key={editing._id} item={editing} mode="edit" open onOpenChange={(open) => !open && setEditing(null)} />
      )}
      <AdjustmentDialog
        orgId={orgId}
        items={adjustTarget ?? []}
        open={adjustTarget !== null}
        onOpenChange={(open) => !open && setAdjustTarget(null)}
        onDone={() => {
          setAdjustTarget(null);
          setSelected(new Map());
        }}
      />

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar producto?</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará <strong>{toDelete?.name}</strong> del almacén de forma permanente
              {toDelete && toDelete.quantity > 0 ? <> junto con sus <strong>{toDelete.quantity}</strong> unidades en stock</> : null}.
              Si solo quieres dejar de usarlo, márcalo como inactivo desde su edición. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
            <AlertDialogClose
              render={<Button variant="destructive" type="button">Sí, eliminar</Button>}
              onClick={() => toDelete && handleDelete(toDelete)}
            />
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
