"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { Combobox, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxPopup } from "@/components/ui/combobox";
import { useDebounce } from "@/hooks/use-debounce";
import { usePeopleSearch } from "@/hooks/use-people";

type Option = { value: string; label: string };

const toOption = (person: { _id: string; name: string; documentId?: string }): Option => ({
  value: person._id,
  label: [person.name, person.documentId].filter(Boolean).join(" · "),
});

/** Como `SearchSelect`, para elegir a una persona: busca en el servidor al escribir, sin bajar la lista entera. */
export function PersonSelect({ id, label, value, onChange, placeholder = "Buscar cliente..." }: {
  id?: string;
  /** Nombre accesible cuando no hay un <Label htmlFor> asociado. */
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const { orgId } = useOrg();
  const [text, setText] = useState("");
  const typed = text.trim();
  const term = useDebounce(typed, 250);
  const found = usePeopleSearch(orgId, term);
  const person = useQuery(api.clients.getById, value ? { id: value as Id<"clients"> } : "skip");
  const waiting = typed !== term || (term !== "" && found === undefined);

  return (
    <Combobox
      items={typed && !waiting ? (found ?? []).map(toOption) : []}
      value={person ? toOption(person) : null}
      isItemEqualToValue={(a, b) => (a as Option).value === (b as Option).value}
      onValueChange={(next) => next && onChange((next as Option).value)}
      // Al elegir, el campo muestra el nombre: eso no es una búsqueda nueva
      onInputValueChange={(next, details) => setText(details.reason === "input-change" ? next : "")}
      filter={null}
    >
      <ComboboxInput id={id} aria-label={label} placeholder={placeholder} onFocus={(e) => e.currentTarget.select()} />
      <ComboboxPopup>
        <ComboboxEmpty>{!typed ? "Escribe un nombre, cédula, teléfono o placa." : waiting ? "Buscando..." : "Sin coincidencias."}</ComboboxEmpty>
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
