"use client";

import { searchMatcher } from "@convex/lib/searchText";
import { useCallback, useMemo, useState } from "react";
import { useDebounce } from "@/hooks/use-debounce";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { CategoryForm, CategoryDoc } from "./category-form";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  Drawer,
  DrawerPopup,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
  DrawerClose,
} from "@/components/ui/drawer";
import { CloseIcon, FolderOpenIcon, PencilIcon, TagIcon, PackageIcon, ContactsIcon, SearchIcon } from "@/components/icons";
import { Id } from "@convex/_generated/dataModel";
import type { Doc } from "@convex/_generated/dataModel";

type Supplier = Pick<Doc<"clients">, "_id" | "name">;

export function CategorySidebar({
  selectedCategoryId,
  supplierFilter,
  suppliers,
  categories,
  onSelectCategory,
  onSelectSupplier,
}: {
  selectedCategoryId: string;
  supplierFilter: Id<"clients"> | "all";
  suppliers: Supplier[];
  /** Sin definir mientras cargan. */
  categories: CategoryDoc[] | undefined;
  onSelectCategory: (id: string) => void;
  onSelectSupplier: (id: Id<"clients"> | "all") => void;
}) {
  const [supplierDrawerOpen, setSupplierDrawerOpen] = useState(false);
  const [supplierSearchTerm, setSupplierSearchTerm] = useState("");

  const selectedSupplier = suppliers.find((s) => s._id === supplierFilter);

  const filteredSuppliers = suppliers.filter((s) =>
    searchMatcher(supplierSearchTerm)(s.name)
  );

  return (
    <>
      {/* ── Drawer de selección de proveedor ── */}
      <Drawer position="right" open={supplierDrawerOpen} onOpenChange={setSupplierDrawerOpen}>
        <DrawerPopup variant="inset" className="w-80 h-full flex flex-col bg-background rounded-l-2xl border-l">
          <DrawerHeader className="shrink-0 pt-6 pb-2 px-4 text-left">
            <DrawerTitle>Filtrar por proveedor</DrawerTitle>
            <DrawerDescription>Selecciona un proveedor para ver sus productos.</DrawerDescription>
          </DrawerHeader>
          <div className="px-4 pb-2">
             <div className="relative">
                <input
                  type="text"
                  placeholder="Buscar proveedor..."
                  value={supplierSearchTerm}
                  onChange={(e) => setSupplierSearchTerm(e.target.value)}
                  className="w-full h-9 rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground shadow-sm transition-colors focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <SearchIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
             </div>
          </div>
          
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2 space-y-0.5">
            <button
              onClick={() => { onSelectSupplier("all"); setSupplierDrawerOpen(false); }}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm w-full text-left transition-colors",
                supplierFilter === "all"
                  ? "bg-primary/10 text-primary font-medium"
                  : "hover:bg-muted text-muted-foreground hover:text-foreground"
              )}
            >
              <PackageIcon className="size-4 shrink-0" />
              Todos los proveedores
            </button>
            {filteredSuppliers.length === 0 && (
              <p className="text-center text-sm text-muted-foreground py-8">
                {suppliers.length === 0 ? "No hay proveedores registrados." : "No se encontraron proveedores."}
              </p>
            )}
            {filteredSuppliers.map((s) => (
              <button
                key={s._id}
                onClick={() => { onSelectSupplier(s._id as Id<"clients">); setSupplierDrawerOpen(false); }}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm w-full text-left transition-colors",
                  supplierFilter === s._id
                    ? "bg-primary/10 text-primary font-medium"
                    : "hover:bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                <ContactsIcon className="size-4 shrink-0" />
                {s.name}
              </button>
            ))}
          </div>

          <DrawerFooter className="sticky bottom-0 z-10 shrink-0 flex-row justify-end gap-2 px-4 py-4 border-t mt-4">
            <DrawerClose render={<Button variant="outline" className="w-full" />}>
              Cerrar
            </DrawerClose>
          </DrawerFooter>
        </DrawerPopup>
      </Drawer>


      {/* ── Sidebar ── */}
      <div className="hidden md:flex h-full w-56 shrink-0">
        <div className="flex h-full w-full flex-col gap-5 p-0">

          {/* Los filtros rápidos (sin stock, bajo stock…) viven en la segunda fila del encabezado */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-col gap-0.5">
              {/* Por Proveedor */}
              <button
                onClick={() => setSupplierDrawerOpen(true)}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors w-full",
                  supplierFilter !== "all"
                    ? "bg-info/10 text-info-foreground font-medium"
                    : "hover:bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                <ContactsIcon className="size-4 shrink-0" />
                <span className="flex-1 truncate leading-none">
                  {supplierFilter !== "all" && selectedSupplier
                    ? selectedSupplier.name
                    : "Por Proveedor"}
                </span>
                {supplierFilter !== "all" && (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => { e.stopPropagation(); onSelectSupplier("all"); }}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onSelectSupplier("all"); } }}
                    className="ml-auto rounded p-0.5 transition-colors hover:bg-foreground/10"
                    aria-label="Quitar filtro de proveedor"
                  >
                    <CloseIcon className="size-3.5" />
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Categorías */}
          <CategoriesList
            categories={categories}
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={onSelectCategory}
          />
        </div>
      </div>
    </>
  );
}

/** Filas que se dibujan de una vez; al acercarse al final se suman otras tantas. */
const CHUNK = 60;

// Subcomponente que renderiza el árbol de categorías
function CategoriesList({
  categories,
  selectedCategoryId,
  onSelectCategory,
}: {
  /** Sin definir mientras cargan. */
  categories: CategoryDoc[] | undefined;
  selectedCategoryId: string;
  onSelectCategory: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const term = useDebounce(search.trim());
  const [shown, setShown] = useState({ term, count: CHUNK });
  if (shown.term !== term) setShown({ term, count: CHUNK });

  // El árbol en una sola lista (cada padre seguido de sus hijas), ya filtrado por la búsqueda
  const rows = useMemo(() => {
    const byName = [...(categories ?? [])].sort((a, b) => a.name.localeCompare(b.name, "es"));
    const children = new Map<string, CategoryDoc[]>();
    for (const c of byName) if (c.parentId) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
    const matches = searchMatcher(term);
    return byName
      .filter((c) => !c.parentId)
      .flatMap((root) => {
        const all = children.get(root._id) ?? [];
        const found = matches(root.name) ? all : all.filter((child) => matches(child.name));
        if (!matches(root.name) && found.length === 0) return [];
        return [{ category: root, level: 0, hasChildren: all.length > 0 }, ...found.map((child) => ({ category: child, level: 1, hasChildren: false }))];
      });
  }, [categories, term]);

  // La marca del final se vuelve a montar tras cada tanda, por si sigue a la vista
  const loadMore = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        setShown((current) => ({ ...current, count: current.count + CHUNK }));
      },
      { rootMargin: "200px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const renderRow = ({ category, level, hasChildren }: { category: CategoryDoc; level: number; hasChildren: boolean }) => {
    const isSelected = selectedCategoryId === category._id;

    return (
      <div key={category._id} className="flex w-full shrink-0 flex-col">
        <div
          className={cn(
            "group flex items-center justify-between rounded-md transition-colors text-sm",
            isSelected
              ? "bg-info/10 text-info-foreground font-medium"
              : "hover:bg-muted text-muted-foreground hover:text-foreground"
          )}
          style={{ paddingLeft: `${level * 16}px` }}
        >
          <button
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelectCategory(category._id)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {hasChildren ? <FolderOpenIcon className="size-4 shrink-0" /> : <TagIcon className="ml-0.5 size-3.5 shrink-0 opacity-50" />}
            <span className="truncate">{category.name}</span>
          </button>
          <div className="pr-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100" onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
            <CategoryForm
              category={category}
              trigger={
                <Button type="button" variant="ghost" size="icon-sm" className="h-6 w-6" aria-label={`Editar categoría ${category.name}`}
                  onClick={(e) => e.stopPropagation()} onMouseDown={(e) => e.stopPropagation()}>
                  <PencilIcon className="size-3.5" />
                </Button>
              }
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div data-tour="categorias" className="flex flex-col gap-1.5 flex-1 min-h-0">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">Categorías</h2>
        <CategoryForm trigger={<Button variant="outline" size="sm">+ Crear</Button>} />
      </div>
      <Input size="sm" type="search" aria-label="Buscar categoría" placeholder="Buscar categoría..." value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="flex flex-1 flex-col gap-0.5 overflow-y-auto pr-1 -mr-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
        <button
          className={cn(
            "flex items-center gap-2 px-2 py-1.5 rounded-md transition-colors text-sm w-full text-left",
            selectedCategoryId === "all"
              ? "bg-info/10 text-info-foreground font-medium"
              : "hover:bg-muted text-muted-foreground hover:text-foreground"
          )}
          onClick={() => onSelectCategory("all")}
        >
          <div className="p-0.5 ml-1"><PackageIcon className="size-4" /></div>
          <span>Todos</span>
        </button>
        {categories === undefined ? (
          Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="mx-2 my-1.5 h-5" />)
        ) : rows.length === 0 ? (
          <div className="text-center py-4 text-xs text-muted-foreground">{term ? "Sin coincidencias." : "No hay categorías."}</div>
        ) : (
          rows.slice(0, shown.count).map(renderRow)
        )}
        {rows.length > shown.count && <div key={shown.count} ref={loadMore} className="h-4 shrink-0" />}
      </div>
    </div>
  );
}
