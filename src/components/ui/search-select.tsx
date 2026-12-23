"use client";

import { searchMatcher } from "@convex/lib/searchText";
import { Combobox, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxPopup } from "@/components/ui/combobox";

type Option = { value: string; label: string };

/** Desplegable con búsqueda, para listas largas. Se escribe en el mismo campo. */
export function SearchSelect({
  id,
  label,
  value,
  options,
  onChange,
  placeholder = "Buscar...",
}: {
  id?: string;
  /** Nombre accesible cuando no hay un <Label htmlFor> asociado. */
  label?: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <Combobox
      items={options}
      value={options.find((option) => option.value === value) ?? null}
      onValueChange={(next) => next && onChange((next as Option).value)}
      filter={(option, query) => searchMatcher(query)((option as Option).label)}
      // Con cientos de opciones no se dibujan todas: escribiendo aparece cualquiera
      limit={100}
    >
      <ComboboxInput id={id} aria-label={label} placeholder={placeholder} onFocus={(e) => e.currentTarget.select()} />
      <ComboboxPopup>
        <ComboboxEmpty>Sin coincidencias.</ComboboxEmpty>
        <ComboboxList>
          {(option: Option) => (
            <ComboboxItem key={option.value} value={option}>
              {option.label}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
