"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { Drawer, DrawerClose, DrawerFooter, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { FiltersInSheet } from "@/components/list-toolbar";
import { Button } from "@/components/ui/button";
import { TourButton } from "@/components/help/tour-button";
import type { TourStep } from "@/lib/tours";
import { ChevronLeftIcon, CloseIcon, ListFilterIcon, SearchIcon } from "@/components/icons";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useTopbar, useTopbarActive } from "@/components/app-shell";
import { cn } from "@/lib/utils";

/** Búsqueda de la lista de la pantalla: es un ícono que se despliega en el mismo sitio al pulsarlo. */
export type HeaderSearch = {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
};

function HeaderSearchField({ value, onChange, placeholder = "Buscar...", fixed = false }: HeaderSearch & { fixed?: boolean }) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { isMobile } = useSidebar();
  const expanded = fixed || open || value.length > 0;

  // «/» enfoca la búsqueda desde cualquier lugar de la pantalla (si no se está escribiendo en otro campo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isCmdK = e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey;
      if (isCmdK) {
        e.preventDefault();
        setOpen(true);
        requestAnimationFrame(() => inputRef.current?.select());
        return;
      }
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => inputRef.current?.focus());
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const close = () => {
    onChange("");
    setOpen(false);
  };

  if (!expanded) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Buscar"
        title="Buscar (/ o ⌘K)"
        className="text-muted-foreground"
        onClick={() => {
          setOpen(true);
          requestAnimationFrame(() => inputRef.current?.focus());
        }}
      >
        <SearchIcon className="size-5" />
      </Button>
    );
  }

  return (
    <div role="search" data-tour="buscar" className="relative flex w-44 min-w-0 items-center sm:w-80 lg:w-[26rem] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-2 motion-safe:duration-150">
      <SearchIcon className="pointer-events-none absolute left-3 size-4 text-muted-foreground" aria-hidden="true" />
      <input
        ref={inputRef}
        // En el teléfono, el buscador fijo no debe abrir el teclado al entrar a la pantalla
        autoFocus={!fixed || !isMobile}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => !value && !fixed && setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            close();
            e.currentTarget.blur();
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-9 w-full rounded-lg border bg-background pl-9 pr-9 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24 [&::-webkit-search-cancel-button]:hidden"
      />
      {value || !fixed ? (
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Cerrar búsqueda" className="absolute right-1.5 text-muted-foreground" onMouseDown={(e) => e.preventDefault()} onClick={close}>
          <CloseIcon className="size-3.5" />
        </Button>
      ) : (
        <kbd aria-hidden="true" className="pointer-events-none absolute right-2.5 hidden rounded border bg-muted px-1.5 text-2xs font-medium text-muted-foreground sm:block">/</kbd>
      )}
    </div>
  );
}

/**
 * Encabezado único de las pantallas. Se le pasan datos, no piezas:
 *   título · filtros (chips junto al título) ··· búsqueda (ícono) · vista · acciones
 * - `search`: la lupa que se despliega y filtra la lista de la pantalla.
 * - `filters`: chips (FilterChips); con `onClearFilters` aparece «Limpiar filtros» cuando hay algo aplicado.
 * - `view`: interruptor de vista; `actions` (o `children`): botones de la pantalla.
 * - `toolbar`: pantallas antiguas con su propio buscador; se muestra entre el título y las acciones.
 * En el teléfono, con `stacked`, los filtros se abren con un botón en un panel inferior (salvo `inlineFilters`).
 */
/** Flecha de regreso, a la izquierda del título: la navegación no se mezcla con las acciones de la derecha. */
export type HeaderBack = { href: string; label: string };

function BackArrow({ href, label }: HeaderBack) {
  return (
    <Button variant="ghost" size="sm" className="shrink-0 gap-1 px-2 text-muted-foreground" aria-label={label} title={label} render={<Link href={href} />}>
      <ChevronLeftIcon className="size-5" />
      {/* En el teléfono queda solo la flecha: el título necesita el sitio */}
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}

export function AppHeader({
  title,
  tour,
  hideTitle,
  back,
  mobileTitle,
  filters,
  filtersActive,
  onClearFilters,
  search,
  view,
  actions,
  children,
  toolbar,
  stacked = false,
  filtersLabel,
  inlineFilters,
  className,
}: {
  title: string;
  /** Recorrido de ayuda de la pantalla: pone el botón «?» entre las acciones. */
  tour?: TourStep[];
  /** El título no se ve (la pantalla ya se entiende sola), pero sigue para lectores de pantalla. Solo con `stacked`. */
  hideTitle?: boolean;
  back?: HeaderBack;
  mobileTitle?: string;
  filters?: ReactNode;
  /** Hay filtros o búsqueda aplicados (muestra «Limpiar filtros»). */
  filtersActive?: boolean;
  onClearFilters?: () => void;
  search?: HeaderSearch;
  view?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  toolbar?: ReactNode;
  /** Dos filas: arriba menú + título + búsqueda (siempre abierta, ancho fijo) + acciones; abajo filtros y `view`. */
  stacked?: boolean;
  /** Texto del botón que abre los filtros en el teléfono. */
  filtersLabel?: string;
  /** Lo que va en `filters` no son filtros (p. ej. datos del proveedor): en el teléfono se queda a la vista. */
  inlineFilters?: boolean;
  className?: string;
}) {
  const hasFilters = Boolean(filters);
  if (stacked) {
    return (
      <StackedHeader tour={tour} hideTitle={hideTitle} back={back} filtersLabel={filtersLabel} inlineFilters={inlineFilters} title={title} mobileTitle={mobileTitle} filters={filters} filtersActive={filtersActive} onClearFilters={onClearFilters} search={search} view={view} actions={actions} className={className}>
        {children}
      </StackedHeader>
    );
  }
  return (
    <header className={cn("sticky top-0 z-10 shrink-0 border-b bg-background px-4 py-3 sm:px-6", className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 md:flex-nowrap">
        <div className="flex min-w-0 items-center gap-3 md:gap-4">
          <SidebarTrigger className="-ml-1.5 text-muted-foreground" />
          {back && <BackArrow {...back} />}
          <h1 className="truncate text-sm font-semibold md:text-base">
            <span className="md:hidden">{mobileTitle ?? title}</span>
            <span className="hidden md:inline">{title}</span>
          </h1>
        </div>

        {/* Filtros: en escritorio junto al título; en pantallas estrechas, en su propia fila desplazable */}
        {hasFilters && (
          <div data-tour="filtros" className="order-last flex w-full min-w-0 items-center gap-3 overflow-x-auto md:order-none md:w-auto md:flex-1 md:overflow-visible">
            {filters}
            {filtersActive && onClearFilters && (
              <Button type="button" variant="ghost" size="xs" className="shrink-0 text-muted-foreground" onClick={onClearFilters}>
                Limpiar filtros
              </Button>
            )}
          </div>
        )}

        {/* Pantallas antiguas con su propio buscador */}
        {toolbar && !hasFilters && (
          <div data-tour="buscar" className="order-last flex w-full min-w-0 items-center justify-center md:order-none md:mx-auto md:w-[400px] lg:w-[448px]">{toolbar}</div>
        )}

        <div className="ml-auto flex min-w-0 shrink-0 items-center justify-end gap-2">
          {search && <HeaderSearchField {...search} />}
          {view}
          {actions}
          {children}
          {tour && <TourButton steps={tour} />}
        </div>
      </div>
    </header>
  );
}

/** Título, búsqueda y acciones van a la barra superior del shell; aquí solo queda la fila de filtros dentro del panel. */
function StackedHeader({ title, tour, hideTitle, back, mobileTitle, filters, filtersActive, onClearFilters, search, view, actions, children, className, filtersLabel = "Filtros", inlineFilters }: Omit<Parameters<typeof AppHeader>[0], "stacked" | "toolbar">) {
  useTopbarActive();
  const { slot } = useTopbar();
  const { isMobile } = useSidebar();
  const [sheetOpen, setSheetOpen] = useState(false);
  const hasFilters = Boolean(filters);
  const inSheet = isMobile && !inlineFilters;
  return (
    <>
      {slot &&
        createPortal(
          <>
            {back && <BackArrow {...back} />}
            <h1 className={hideTitle ? "sr-only" : "min-w-0 truncate text-sm font-semibold md:text-base"}>
              <span className="md:hidden">{mobileTitle ?? title}</span>
              <span className="hidden md:inline">{title}</span>
            </h1>
            <div className="ml-auto flex min-w-0 shrink-0 items-center justify-end gap-2">
              {search && <HeaderSearchField {...search} fixed />}
              {actions}
              {children}
              {tour && <TourButton steps={tour} />}
            </div>
          </>,
          slot,
        )}
      {(hasFilters || view) && (
        <header className={cn("sticky top-0 z-10 flex shrink-0 items-center gap-3 border-b bg-background px-4 py-3 sm:px-6", className)}>
          <div data-tour="filtros" className="flex min-w-0 flex-1 items-center gap-3 overflow-x-auto max-md:[scrollbar-width:none]">
            {!inSheet ? (
              filters
            ) : hasFilters ? (
              <Button type="button" variant="outline" size="sm" className="shrink-0 gap-1.5" aria-haspopup="dialog" onClick={() => setSheetOpen(true)}>
                <ListFilterIcon className="size-4" />
                {filtersLabel}
                {filtersActive && <span className="size-1.5 rounded-full bg-foreground" aria-label="(hay filtros aplicados)" />}
              </Button>
            ) : null}
            {filtersActive && onClearFilters && (
              <Button type="button" variant="ghost" size="xs" className="shrink-0 text-muted-foreground" onClick={onClearFilters}>
                Limpiar filtros
              </Button>
            )}
          </div>
          {view && <div className="flex shrink-0 items-center gap-2">{view}</div>}
        </header>
      )}
      {hasFilters && inSheet && (
        <Drawer position="bottom" open={sheetOpen} onOpenChange={setSheetOpen}>
          <DrawerPopup showBar className="max-h-[85dvh]">
            <DrawerHeader>
              <DrawerTitle>{filtersLabel}</DrawerTitle>
            </DrawerHeader>
            <DrawerPanel>
              <FiltersInSheet.Provider value={true}>
                <div className="flex flex-col items-start gap-5">{filters}</div>
              </FiltersInSheet.Provider>
            </DrawerPanel>
            <DrawerFooter>
              {filtersActive && onClearFilters && (
                <Button type="button" variant="ghost" onClick={onClearFilters}>
                  Limpiar filtros
                </Button>
              )}
              <DrawerClose render={<Button type="button" />}>Listo</DrawerClose>
            </DrawerFooter>
          </DrawerPopup>
        </Drawer>
      )}
    </>
  );
}
