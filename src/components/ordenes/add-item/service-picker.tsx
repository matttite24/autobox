"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ordenes/number-input";
import { useDebounce } from "@/hooks/use-debounce";
import { PencilEdit01Icon } from "hugeicons-react";
import { ItemSearchInput } from "./item-search-input";
import { lineTotal } from "./pricing";
import { errorMessage, notifyError, notifySuccess } from "./use-items-target";
import { useAddActions } from "./use-add-actions";
import type { ItemDraft, ItemsTarget, OrderItem, ServiceItem } from "./types";
import * as money from "@convex/lib/money";

function matchesSearch(service: ServiceItem, term: string) {
  if (!term) return true;
  const t = term.toLowerCase();
  return (
    service.name.toLowerCase().includes(t) ||
    (service.description || "").toLowerCase().includes(t) ||
    service.billingType.toLowerCase().includes(t)
  );
}

/** Catálogo de servicios: clic añade 1 unidad; el lápiz permite ajustar detalle, cantidad y precio. */
export function ServicePicker({ target, onDone }: { target: ItemsTarget; onDone: () => void }) {
  const { items, orgId } = target;
  const { saveItems, addService: addOne } = useAddActions(target);
  const services = useQuery(api.services.get, orgId ? { orgId, status: "Activo" } : "skip") as
    | ServiceItem[]
    | undefined;

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search.trim(), 250);
  const [selected, setSelected] = useState<ServiceItem | null>(null);
  const [draft, setDraft] = useState<ItemDraft>({ description: "", quantity: 1, unitPrice: 0 });

  const visible = (services || []).filter((service) => matchesSearch(service, debouncedSearch));

  const openEditor = (service: ServiceItem) => {
    setSelected(service);
    setDraft({ description: service.name, quantity: 1, unitPrice: service.salePrice });
  };

  const submitEditor = async () => {
    const description = draft.description.trim() || selected?.name || "";
    if (!description) return notifyError("El servicio requiere una descripción.");
    const quantity = Number(draft.quantity) || 1;
    const unitPrice = Number(draft.unitPrice) || selected?.salePrice || 0;
    const orderItem: OrderItem = {
      id: crypto.randomUUID(),
      type: "service",
      description,
      quantity,
      unitPrice,
      total: quantity * unitPrice,
    };
    try {
      await saveItems([...items, orderItem]);
      notifySuccess("Servicio añadido", `${description} guardado en la orden.`);
      setSelected(null);
      onDone();
    } catch (error) {
      notifyError(errorMessage(error, "No se pudo guardar el servicio."));
    }
  };

  return (
    <div className="space-y-2">
      <Label>Servicios disponibles</Label>
      <ItemSearchInput value={search} onChange={setSearch} placeholder="Buscar servicio por nombre o descripción" />

      <div className="max-h-72 overflow-y-auto rounded-2xl border bg-muted/20">
        {visible.length === 0 ? (
          <p className="px-3 py-4 text-sm text-muted-foreground">No hay servicios activos que coincidan con la búsqueda.</p>
        ) : (
          visible.map((service) => {
            const isSelected = selected?._id === service._id;
            return (
              <div
                key={service._id}
                role="button"
                tabIndex={0}
                onClick={() => addOne(service)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    addOne(service);
                  }
                }}
                className={`flex w-full items-start justify-between gap-3 border-b px-3 py-3 text-left last:border-b-0 cursor-pointer transition-colors ${
                  isSelected ? "bg-primary/10 border-primary/40 ring-1 ring-primary/30" : "hover:bg-muted/60"
                }`}
              >
                <div className="min-w-0">
                  <span className="truncate text-sm font-medium">{service.name}</span>
                  <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                    {service.description || "Sin descripción"} · {service.billingType === "unit" ? "Por unidad" : "Por hora"}
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-2">
                  <div className="text-right">
                    <div className="text-sm font-semibold">{money.format(service.salePrice)}</div>
                    <div className="text-2xs text-muted-foreground">Costo {money.format(service.costPrice)}</div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-xs"
                    className={`rounded-full ${isSelected ? "bg-primary text-primary-foreground border-primary hover:bg-primary/90" : "text-muted-foreground"}`}
                    aria-label={`Configurar servicio ${service.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditor(service);
                    }}
                  >
                    <PencilEdit01Icon className="size-3.5" />
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {selected && (
        <div className="space-y-3 rounded-xl border bg-background p-3 mt-3">
          <div className="flex items-center justify-between gap-3">
            <Label className="text-sm font-semibold">{selected.name}</Label>
            <span className="text-2xs text-muted-foreground">Mano de obra</span>
          </div>

          <div className="space-y-2">
            <Label htmlFor="serviceDesc">Descripción / Detalle</Label>
            <Input
              id="serviceDesc"
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder="Nombre o detalle del trabajo"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="serviceQuantity">Cantidad / Horas</Label>
              <NumberInput id="serviceQuantity" min={0.5} step={0.5} value={draft.quantity} onValueChange={(v) => setDraft({ ...draft, quantity: v })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="servicePrice">Precio Unitario ($)</Label>
              <NumberInput id="servicePrice" min={0} step={0.01} value={draft.unitPrice} onValueChange={(v) => setDraft({ ...draft, unitPrice: v })} />
            </div>
          </div>

          <div className="bg-muted/40 p-3 rounded-lg flex justify-between items-center text-sm">
            <span className="text-muted-foreground">Total servicio:</span>
            <span className="font-bold text-base">{money.format(lineTotal(draft.quantity, draft.unitPrice))}</span>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(null)}>
              Cerrar
            </Button>
            <Button type="button" size="sm" onClick={submitEditor}>
              Añadir servicio
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
