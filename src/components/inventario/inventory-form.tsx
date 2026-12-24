"use client";

import { searchMatcher } from "@convex/lib/searchText";
import { SearchSelect } from "@/components/ui/search-select";
import { useState, useRef, useEffect } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { Building04Icon, Cancel01Icon, Search01Icon } from "hugeicons-react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NumberInput } from "@/components/ordenes/number-input";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import {
  Drawer,
  DrawerTrigger,
  DrawerPopup,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
  DrawerClose,
} from "@/components/ui/drawer";
import { toastManager } from "@/components/ui/toast";
import { useOrg } from "@/components/providers/org-provider";
import { useDeferredOpen } from "@/hooks/use-deferred-open";
import { PlusSignIcon } from "hugeicons-react";
import * as money from "@convex/lib/money";
import { UNITS } from "@convex/lib/units";
import { SelectField } from "@/components/ui/select-field";

export type InventoryDoc = {
  _id: Id<"inventory">;
  orgId: Id<"organizations">;
  name: string;
  brand?: string;
  unit?: string;
  sku?: string;
  partNumber?: string;
  altPartNumbers?: string;
  code?: string;
  description?: string;
  categoryId: Id<"categories">;
  quantity: number;
  minQuantity?: number;
  costPrice?: number;
  salePrice: number;
  supplier?: string;
  supplierIds?: Id<"clients">[];
  location?: string;
  status: "Activo" | "Inactivo";
};

type InventoryFormMode = "create" | "edit";

type Supplier = { _id: Id<"clients">; name: string };

function SupplierMultiSelect({
  suppliers,
  selected,
  onChange,
  disabled,
}: {
  suppliers: Supplier[];
  selected: Id<"clients">[];
  onChange: (ids: Id<"clients">[]) => void;
  disabled?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedSet = new Set(selected);
  const selectedSuppliers = suppliers.filter((s) => selectedSet.has(s._id));
  const filtered = suppliers.filter(
    (s) => !selectedSet.has(s._id) && searchMatcher(search)(s.name),
  );

  const toggle = (id: Id<"clients">) => {
    onChange(selectedSet.has(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };

  if (!suppliers.length) {
    return (
      <div className="space-y-1">
        <Label>Proveedores</Label>
        <p className="text-xs text-muted-foreground py-1">
          No hay proveedores registrados. Agrégalos en <strong>Personas</strong> con el rol «Proveedor».
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-1" ref={containerRef}>
      <Label>Proveedores</Label>

      {/* Selected chips */}
      {selectedSuppliers.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-1">
          {selectedSuppliers.map((s) => (
            <span
              key={s._id}
              className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-xs font-medium bg-muted text-foreground border"
            >
              <Building04Icon className="size-3 shrink-0" />
              {s.name}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => toggle(s._id)}
                  className="ml-0.5 rounded-full hover:bg-foreground/10 p-0.5"
                  aria-label={`Quitar ${s.name}`}
                >
                  <Cancel01Icon className="size-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Search input + dropdown */}
      {!disabled && (
        <div className="relative">
          <div className="flex items-center gap-2 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-within:ring-1 focus-within:ring-ring">
            <Search01Icon className="size-4 shrink-0 text-muted-foreground" />
            <input
              type="text"
              placeholder={selectedSuppliers.length ? "Agregar otro proveedor…" : "Buscar proveedor…"}
              value={search}
              onChange={(e) => { setSearch(e.target.value); setOpen(true); }}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 150)}
              className="flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
            />
          </div>

          {open && (filtered.length > 0 || search) && (
            <div className="absolute z-50 mt-1 w-full max-h-48 overflow-y-auto rounded-md border bg-popover shadow-md">
              {filtered.length === 0 ? (
                <p className="px-3 py-2 text-xs text-muted-foreground">Sin resultados.</p>
              ) : (
                filtered.map((s) => (
                  <button
                    key={s._id}
                    type="button"
                    onMouseDown={(e) => { e.preventDefault(); toggle(s._id); setSearch(""); }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-accent text-left"
                  >
                    <Building04Icon className="size-3.5 shrink-0 text-muted-foreground" />
                    {s.name}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function InventoryForm({
  item,
  trigger,
  open: openProp,
  onOpenChange,
  mode = "create",
  defaults,
  stockFromPurchase,
  onCreated,
}: {
  item?: InventoryDoc;
  trigger?: React.ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  mode?: InventoryFormMode;
  /** Valores iniciales de un producto nuevo (p. ej. el proveedor de la compra desde la que se crea). */
  defaults?: Partial<Pick<InventoryDoc, "name" | "sku" | "supplier" | "supplierIds" | "quantity" | "costPrice">>;
  /** El stock lo suma la compra: no se pide aquí. */
  stockFromPurchase?: boolean;
  onCreated?: (id: Id<"inventory">) => void;
}) {
  const { orgId } = useOrg();
  const isEditing = mode === "edit";
  const createItem = useMutation(api.inventory.create);
  const updateItem = useMutation(api.inventory.update);
  const categories = useQuery(api.categories.list, orgId ? { orgId } : "skip");
  const orgSettings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const supplierList = useQuery(api.clients.get, orgId ? { orgId, type: "Proveedor" } : "skip");

  const calculatePrice = (cost: number, percentage: number, rounding: string) => {
    const rawPrice = money.markup(cost, percentage);
    switch (rounding) {
      case "nearest": return Math.round(rawPrice);
      case "up": return Math.ceil(rawPrice);
      case "down": return Math.floor(rawPrice);
      default: return money.round(rawPrice);
    }
  };

  const [openInternal, setOpenInternal] = useState(false);
  // Una instancia que se monta ya abierta (edición desde la lista) se difiere para que el panel anime
  const deferredOpen = useDeferredOpen(openProp);
  const open = deferredOpen !== undefined ? deferredOpen : openInternal;
  const setOpen = (v: boolean) => { setOpenInternal(v); onOpenChange?.(v); };
  const buildFormData = (src?: InventoryDoc) => ({
    name: src?.name || defaults?.name || "",
    brand: src?.brand || "",
    unit: src?.unit || "",
    sku: src?.sku || defaults?.sku || "",
    partNumber: src?.partNumber || "",
    altPartNumbers: src?.altPartNumbers || "",
    code: src?.code || "",
    description: src?.description || "",
    categoryId: src?.categoryId || "",
    quantity: src?.quantity ?? defaults?.quantity ?? (1 as number | string),
    minQuantity: src?.minQuantity ?? (0 as number | string),
    costPrice: src?.costPrice ?? defaults?.costPrice ?? (0 as number | string),
    salePrice: src?.salePrice ?? (0 as number | string),
    supplier: src?.supplier || defaults?.supplier || "",
    supplierIds: src?.supplierIds ?? defaults?.supplierIds ?? ([] as Id<"clients">[]),
    location: src?.location || "",
    status: src?.status || "Activo",
  });

  const [formData, setFormData] = useState(() => buildFormData(item));
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof ReturnType<typeof buildFormData>>(key: K, value: ReturnType<typeof buildFormData>[K]) =>
    setFormData((f) => ({ ...f, [key]: value }));

  // Una instancia de "nuevo" se reutiliza: al abrir se limpia
  useEffect(() => {
    if (open && !item) queueMicrotask(() => setFormData(buildFormData()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const cost = Number(formData.costPrice) || 0;
  const sale = Number(formData.salePrice) || 0;
  const margin = money.sub(sale, cost);
  const marginPct = cost > 0 ? Math.round((margin / cost) * 100) : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.categoryId) {
      return toastManager.add({ type: "error", title: "Faltan datos", description: "El nombre y la categoría son obligatorios." });
    }
    setSaving(true);
    try {
      const dataToSave = {
        ...formData,
        name: formData.name.trim(),
        brand: formData.brand.trim(),
        sku: formData.sku.trim() || undefined,
        // Siempre se envían: vacío borra lo guardado
        partNumber: formData.partNumber.trim(),
        altPartNumbers: formData.altPartNumbers.trim(),
        // Sin código interno, el servidor genera uno
        code: formData.code.trim() || undefined,
        quantity: Number(formData.quantity) || 0,
        minQuantity: Number(formData.minQuantity) || 0,
        costPrice: Number(formData.costPrice) || 0,
        salePrice: Number(formData.salePrice) || 0,
        categoryId: formData.categoryId as Id<"categories">,
      };

      if (isEditing) {
        // El stock no se cambia desde aquí: cada cambio de existencias debe quedar en un ajuste con motivo
        const { quantity: _quantity, ...rest } = dataToSave;
        void _quantity;
        await updateItem({ id: item!._id, ...rest });
        toastManager.add({ type: "success", title: "Actualizado", description: "El producto ha sido modificado." });
      } else {
        if (!orgId) throw new Error("No organization selected");
        const id = await createItem({ ...dataToSave, orgId });
        onCreated?.(id);
        toastManager.add({ type: "success", title: "Creado", description: "El producto ha sido registrado." });
      }
      setOpen(false);
    } catch (error) {
      toastManager.add({ type: "error", title: `No se pudo ${isEditing ? "actualizar" : "crear"}`, description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  const categoryItems = (categories ?? []).map((c) => ({ value: c._id as string, label: c.name })).sort((a, b) => a.label.localeCompare(b.label, "es"));

  return (
    <Drawer position="right" open={open} onOpenChange={setOpen}>
      {openProp === undefined && (
        <DrawerTrigger
          render={
            trigger ?? (
              <Button className="gap-2">
                <PlusSignIcon className="size-4" />
                Nuevo Producto
              </Button>
            )
          }
          nativeButton
        />
      )}
      <DrawerPopup variant="straight" className="w-full sm:max-w-md">
        <DrawerHeader className="shrink-0 px-6 pb-3 pt-5 text-left">
          <DrawerTitle>{isEditing ? "Editar producto" : "Nuevo producto"}</DrawerTitle>
          <DrawerDescription>
            {isEditing ? "Modifica los datos del producto." : "Registra un producto en el almacén."}
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex-1 min-h-0 overflow-y-auto">
          <form id="inventory-form" onSubmit={handleSubmit} className="space-y-5 px-6 pb-4">
            <Field>
              <FieldLabel>Nombre</FieldLabel>
              <Input autoFocus={!isEditing} value={formData.name} onChange={(e) => set("name", e.target.value)} required placeholder="Filtro de aceite" />
            </Field>

            <Field>
              <FieldLabel>Descripción (opcional)</FieldLabel>
              <Textarea rows={2} value={formData.description} onChange={(e) => set("description", e.target.value)} placeholder="Aplica para modelos..." className="[&_textarea]:resize-none" />
            </Field>

            <div className="grid grid-cols-2 gap-4">
              <Field>
                <FieldLabel>Marca</FieldLabel>
                <Input value={formData.brand} onChange={(e) => set("brand", e.target.value)} placeholder="Bosch" />
              </Field>
              <Field>
                <FieldLabel>Unidad de medida</FieldLabel>
                <SelectField
                  label="Unidad de medida"
                  className="w-full"
                  value={formData.unit}
                  onChange={(next) => set("unit", next)}
                  // Una unidad importada que no está en la lista se conserva como opción
                  options={["", ...new Set<string>([...UNITS, formData.unit].filter(Boolean))].map((unit) => ({ value: unit, label: unit || "Sin unidad" }))}
                />
              </Field>
              <Field>
                <FieldLabel>N° de parte original</FieldLabel>
                <Input value={formData.partNumber} onChange={(e) => set("partNumber", e.target.value)} placeholder="90915-YZZE1" className="font-mono" />
              </Field>
              <Field>
                <FieldLabel>N° de parte alterno</FieldLabel>
                <Input value={formData.altPartNumbers} onChange={(e) => set("altPartNumbers", e.target.value)} placeholder="Separados por coma" className="font-mono" />
              </Field>
              <Field>
                <FieldLabel>SKU (opcional)</FieldLabel>
                <Input value={formData.sku} onChange={(e) => set("sku", e.target.value)} placeholder="FLT-1002" />
              </Field>
              <Field>
                <FieldLabel>Código interno</FieldLabel>
                <Input value={formData.code} onChange={(e) => set("code", e.target.value)} placeholder="Automático" />
              </Field>
              <Field>
                <FieldLabel>Categoría</FieldLabel>
                <SearchSelect label="Categoría" value={formData.categoryId} options={categoryItems} onChange={(value) => set("categoryId", value)} placeholder="Buscar categoría..." />
              </Field>
              <Field>
                <FieldLabel>Estado</FieldLabel>
                <Select
                  value={formData.status}
                  onValueChange={(value) => value && set("status", value as "Activo" | "Inactivo")}
                  items={[{ value: "Activo", label: "Activo" }, { value: "Inactivo", label: "Inactivo" }]}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Activo">Activo</SelectItem>
                    <SelectItem value="Inactivo">Inactivo</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            {/* Precios */}
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-4">
                <Field>
                  <FieldLabel>Costo</FieldLabel>
                  <NumberInput controls={false} min={0} step={0.01} value={formData.costPrice} onValueChange={(next) => set("costPrice", next)} />
                </Field>
                <Field>
                  <FieldLabel>Precio de venta</FieldLabel>
                  <NumberInput controls={false} min={0} step={0.01} value={formData.salePrice} onValueChange={(next) => set("salePrice", next)} />
                </Field>
              </div>
              {cost > 0 && (
                <p className="text-xs tabular-nums text-muted-foreground">
                  Margen {money.format(margin)}
                  {marginPct !== null && ` · ${marginPct}% sobre el costo`}
                  {margin < 0 && <span className="ml-1 font-medium text-warning-foreground">Vendes por debajo del costo.</span>}
                </p>
              )}
              {cost > 0 && orgSettings?.profitPlans && orgSettings.profitPlans.length > 0 && (
                <div className="rounded-lg border border-dashed bg-muted/30 p-3">
                  <p className="mb-2 text-xs text-muted-foreground">Planes de ganancia: pulsa uno para aplicar su precio</p>
                  <div className="flex flex-wrap gap-2">
                    {orgSettings.profitPlans.map((plan) => {
                      const suggestedPrice = calculatePrice(cost, plan.percentage, plan.rounding);
                      return (
                        <button
                          type="button"
                          key={plan.id}
                          onClick={() => set("salePrice", suggestedPrice)}
                          className="flex flex-col items-start rounded-md border bg-background px-3 py-1.5 text-xs outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          <span className="font-medium">
                            {plan.name} <span className="font-normal text-muted-foreground">(+{plan.percentage}%)</span>
                          </span>
                          <span className="font-semibold tabular-nums">{money.format(suggestedPrice)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Stock */}
            <div className="grid grid-cols-2 gap-4">
              {!stockFromPurchase && (
<Field>
                <FieldLabel>Stock actual</FieldLabel>
                {isEditing ? (
                  <p className="flex h-9 items-center text-sm tabular-nums">
                    {item?.quantity ?? 0} <span className="ml-2 text-xs text-muted-foreground">Cámbialo con «Ajustar»</span>
                  </p>
                ) : (
                  <NumberInput min={0} step={1} value={formData.quantity} onValueChange={(next) => set("quantity", next)} />
                )}
              </Field>
)}
              <Field>
                <FieldLabel>Stock mínimo (alerta)</FieldLabel>
                <NumberInput min={0} step={1} value={formData.minQuantity} onValueChange={(next) => set("minQuantity", next)} />
              </Field>
            </div>

            <SupplierMultiSelect
              suppliers={supplierList ?? []}
              selected={formData.supplierIds ?? []}
              onChange={(ids) => set("supplierIds", ids)}
            />

            <Field>
              <FieldLabel>Ubicación (opcional)</FieldLabel>
              <Input value={formData.location} onChange={(e) => set("location", e.target.value)} placeholder="Ej: Estante A2" />
            </Field>
          </form>
        </div>

        <DrawerFooter className="shrink-0 flex-row justify-end gap-2 border-t px-6 py-3">
          <DrawerClose render={<Button variant="ghost">Cancelar</Button>} />
          <Button type="submit" form="inventory-form" disabled={saving}>
            {saving ? "Guardando..." : isEditing ? "Guardar cambios" : "Crear producto"}
          </Button>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  );
}
