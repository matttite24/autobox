"use client";

import { useState, useId } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { NetPriceField } from "@/components/ordenes/edit-item/editor-parts";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NumberInput } from "@/components/ordenes/number-input";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import {
  Drawer,
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerPopup,
  DrawerTrigger,
  DrawerTitle,
} from "@/components/ui/drawer";
import { toastManager } from "@/components/ui/toast";
import { PlusSignIcon } from "hugeicons-react";
import { useDeferredOpen } from "@/hooks/use-deferred-open";
import { useOrg } from "@/components/providers/org-provider";
import * as money from "@convex/lib/money";

export type ServiceDoc = {
  _id: Id<"services">;
  orgId: Id<"organizations">;
  name: string;
  description?: string;
  billingType: "unit" | "hour";
  salePrice: number;
  costPrice: number;
  status: "Activo" | "Inactivo";
};

type Props = {
  service?: ServiceDoc;
  trigger?: React.ReactElement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  currency?: string;
};

export function ServiceForm({ service, trigger, open: openProp, onOpenChange, currency = "USD" }: Props) {
  const formId = useId();
  const { orgId } = useOrg();
  const isEditing = !!service;
  const createService = useMutation(api.services.create);
  const updateService = useMutation(api.services.update);
  const [openInternal, setOpenInternal] = useState(false);
  // Una instancia que se monta ya abierta (edición desde la tabla) se difiere para que el panel anime
  const deferredOpen = useDeferredOpen(openProp);
  const open = deferredOpen !== undefined ? deferredOpen : openInternal;
  const setOpen = (next: boolean) => {
    setOpenInternal(next);
    onOpenChange?.(next);
  };

  const fromService = () => ({
    name: service?.name || "",
    description: service?.description || "",
    billingType: service?.billingType || ("unit" as const),
    salePrice: service?.salePrice ?? (0 as number | string),
    costPrice: service?.costPrice ?? (0 as number | string),
    status: service?.status || ("Activo" as const),
  });
  const [formData, setFormData] = useState(fromService);
  const [saving, setSaving] = useState(false);
  // Cada apertura parte de lo guardado: lo escrito y cancelado no se conserva
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setFormData(fromService());
  }
  const settings = useQuery(api.organizations.settings, open && orgId ? { orgId } : "skip");
  const taxRate = settings?.taxRate ?? 15;

  const formatMoneyLabel = `${currency}`;
  const costValue = money.parse(formData.costPrice);
  const margin = money.sub(money.parse(formData.salePrice), costValue);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      return toastManager.add({ type: "error", title: "Error", description: "El nombre es obligatorio." });
    }

    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        name: formData.name.trim(),
        // Al editar, vacía borra la descripción guardada
        description: formData.description.trim() || (isEditing ? "" : undefined),
        billingType: formData.billingType,
        salePrice: Number(formData.salePrice) || 0,
        costPrice: Number(formData.costPrice) || 0,
        status: formData.status,
      };

      if (isEditing) {
        await updateService({ id: service._id, ...payload });
        toastManager.add({ type: "success", title: "Actualizado", description: "El servicio fue modificado." });
      } else {
        if (!orgId) throw new Error("No organization selected");
        await createService({ orgId, ...payload });
        toastManager.add({ type: "success", title: "Creado", description: "El servicio fue registrado." });
      }
      setOpen(false);
    } catch (error) {
      toastManager.add({ type: "error", title: `No se pudo ${isEditing ? "actualizar" : "crear"}`, description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer position="right" open={open} onOpenChange={setOpen}>
      {openProp === undefined && (
        <DrawerTrigger
          render={
            trigger ?? (
              <Button className="gap-2">
                <PlusSignIcon className="size-4" />
                Nuevo Servicio
              </Button>
            )
          }
          nativeButton
        />
      )}
      <DrawerPopup variant="straight" className="w-full sm:max-w-md">
        <DrawerHeader className="shrink-0 px-6 pb-3 pt-5 text-left">
          <DrawerTitle>{isEditing ? "Editar Servicio" : "Nuevo Servicio"}</DrawerTitle>
          <DrawerDescription>
            {isEditing ? "Ajusta el precio o la forma de cobro del servicio." : "Registra un servicio por unidad o por hora."}
          </DrawerDescription>
        </DrawerHeader>

        <div className="flex-1 overflow-y-auto min-h-0">
          <form id={formId} onSubmit={handleSubmit} className="space-y-4 px-6 pb-4">
            <div className="space-y-2">
              <Label htmlFor={`name-${formId}`}>Nombre *</Label>
              <Input
                id={`name-${formId}`}
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Alineación"
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor={`description-${formId}`}>Descripción</Label>
              <Input
                id={`description-${formId}`}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Alineación de las 4 ruedas"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Forma de cobro</Label>
                <Select
                  value={formData.billingType}
                  onValueChange={(value) => value && setFormData({ ...formData, billingType: value as "unit" | "hour" })}
                  items={[{ value: "unit", label: "Por unidad" }, { value: "hour", label: "Por hora" }]}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unit">Por unidad</SelectItem>
                    <SelectItem value="hour">Por hora</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Estado</Label>
                <Select
                  value={formData.status}
                  onValueChange={(value) => value && setFormData({ ...formData, status: value as "Activo" | "Inactivo" })}
                  items={[{ value: "Activo", label: "Activo" }, { value: "Inactivo", label: "Inactivo" }]}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Activo">Activo</SelectItem>
                    <SelectItem value="Inactivo">Inactivo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <NetPriceField value={formData.salePrice} onChange={(next) => setFormData((f) => ({ ...f, salePrice: next }))} taxRate={taxRate} />
              <div className="space-y-2">
                <Label htmlFor={`costPrice-${formId}`}>Costo ({formatMoneyLabel}) *</Label>
                <NumberInput controls={false} min={0} step={0.01} value={formData.costPrice} onValueChange={(next) => setFormData({ ...formData, costPrice: next })} />
              </div>
            </div>

            <div className="rounded-lg border bg-muted/30 p-4">
              <p className="mb-2 text-xs tabular-nums text-muted-foreground">Con IVA {taxRate}%: {money.formatPlain(money.withTax(money.parse(formData.salePrice), taxRate).total)} {formatMoneyLabel}</p>
              <p className="text-xs text-muted-foreground">Margen estimado</p>
              <p className="mt-1 flex items-baseline gap-2 text-lg font-semibold tabular-nums">
                {money.formatPlain(margin)} {formatMoneyLabel}
                {costValue > 0 && <span className="text-sm font-normal text-muted-foreground">{Math.round((margin / costValue) * 100)}% sobre el costo</span>}
              </p>
              {margin < 0 && <p className="mt-1 text-xs text-warning-foreground">El precio de venta es menor que el costo.</p>}
            </div>
          </form>
        </div>

        <DrawerFooter className="shrink-0 flex-row justify-end gap-2 border-t px-6 py-3">
          <DrawerClose render={<Button variant="ghost">Cancelar</Button>} />
          <Button type="submit" form={formId} disabled={saving}>
            {isEditing ? "Guardar Cambios" : "Crear Servicio"}
          </Button>
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  );
}
