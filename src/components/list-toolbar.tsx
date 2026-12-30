"use client";

import { createContext, useContext, useEffect, useState, type ComponentType } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LayoutGridIcon, MenuIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

/**
 * Piezas de filtro de las listas (Personas, Vehículos, Servicios…). Se pasan al `AppHeader`:
 * los chips como `filters`, el interruptor de vista como `view`. La búsqueda es la lupa del encabezado.
 */

export type ChipOption<T extends string> = {
  value: T;
  label: string;
  /** Cuántos elementos cumplen el filtro (se oculta si es 0 o no se conoce). */
  count?: number;
  /** Punto de color con significado (clase de fondo del token). */
  dot?: string;
  icon?: ComponentType<{ className?: string }>;
  /** Color del icono mientras la opción no está activa (clase de texto del token). */
  iconClass?: string;
};

type ChipsProps<T extends string> = {
  label: string;
  /** Texto visible antes de los chips (p. ej. «Ordenar:»); `label` es solo para lectores de pantalla. */
  caption?: string;
  options: ChipOption<T>[];
} & (
  | {
      mode?: "single";
      value: T;
      onChange: (value: T) => void;
      /** Valor al volver a pulsar la opción activa (p. ej. "all"): permite quitar el filtro sin una opción «Todos». */
      clearValue?: T;
    }
  | { mode: "multi"; value: T[]; onChange: (value: T[]) => void }
);

/** En el panel inferior del teléfono los chips se parten en filas y llevan su título encima. */
export const FiltersInSheet = createContext(false);

/** Grupo de chips. `single`: una opción activa (incluye «Todos» como opción); `multi`: se pueden combinar. */
export function FilterChips<T extends string>(props: ChipsProps<T>) {
  const { options, label, caption } = props;
  const inSheet = useContext(FiltersInSheet);
  const isOn = (value: T) => (props.mode === "multi" ? props.value.includes(value) : props.value === value);

  const toggle = (value: T) => {
    if (props.mode === "multi") {
      props.onChange(props.value.includes(value) ? props.value.filter((v) => v !== value) : [...props.value, value]);
    } else if (props.clearValue !== undefined && props.value === value) {
      props.onChange(props.clearValue);
    } else {
      props.onChange(value);
    }
  };

  return (
    <div role="group" aria-label={label} className={cn("flex items-center gap-1.5", inSheet ? "w-full flex-wrap gap-2" : "shrink-0 md:shrink md:flex-wrap")}>
      {inSheet ? (
        <span className="w-full text-sm font-medium">{caption?.replace(/:$/, "") ?? label}</span>
      ) : (
        caption && <span className="mr-1 shrink-0 text-sm text-muted-foreground max-md:hidden">{caption}</span>
      )}
      {options.map((option) => {
        const on = isOn(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(option.value)}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50",
              inSheet && "py-2",
              on ? "border-foreground bg-foreground text-background" : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {option.dot && <span className={cn("size-1.5 shrink-0 rounded-full", on ? "bg-background" : option.dot)} aria-hidden="true" />}
            {option.icon && <option.icon className={cn("size-3.5 shrink-0", !on && option.iconClass)} aria-hidden="true" />}
            {option.label}
            {option.count !== undefined && option.count > 0 && (
              <span className={cn("text-xs tabular-nums", on ? "text-background/70" : "text-muted-foreground")}>{option.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Separador visual entre dos grupos de chips en la misma fila. */
export function ToolbarDivider() {
  return <span className="hidden h-5 w-px bg-border sm:block" aria-hidden="true" />;
}

export type ListView = "cards" | "table";

/** Vista elegida por pantalla, recordada en este navegador (sin almacenamiento disponible: la de `fallback`, tarjetas por defecto). */
export function useStoredView(key: string, fallback: ListView = "cards"): [ListView, (view: ListView) => void] {
  const [view, setViewState] = useState<ListView>(fallback);
  useEffect(() => {
    try {
      queueMicrotask(() => {
        const stored = window.localStorage.getItem(key);
        setViewState(stored === "table" || stored === "cards" ? stored : fallback);
      });
    } catch {
      // sin almacenamiento: se queda en tarjetas
    }
  }, [key, fallback]);
  const setView = (next: ListView) => {
    setViewState(next);
    try {
      window.localStorage.setItem(key, next);
    } catch {
      // no se recuerda
    }
  };
  return [view, setView];
}

export function ViewToggle({ value, onChange }: { value: ListView; onChange: (view: ListView) => void }) {
  return (
    <ToggleGroup value={[value]} onValueChange={(next) => next[0] && onChange(next[0] as ListView)} aria-label="Vista">
      <ToggleGroupItem variant="outline" value="cards" aria-label="Ver como tarjetas"><LayoutGridIcon className="size-4" /></ToggleGroupItem>
      <ToggleGroupItem variant="outline" value="table" aria-label="Ver como tabla"><MenuIcon className="size-4" /></ToggleGroupItem>
    </ToggleGroup>
  );
}
