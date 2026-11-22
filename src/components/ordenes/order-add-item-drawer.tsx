"use client";

import { useState } from "react";
import { Id } from "@convex/_generated/dataModel";
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { Briefcase01Icon, PencilEdit01Icon, Settings01Icon } from "hugeicons-react";
import { InventoryPicker } from "./add-item/inventory-picker";
import { ManualItemForm } from "./add-item/manual-item-form";
import { ServicePicker } from "./add-item/service-picker";
import type { ItemsTarget, OrderItem } from "./add-item/types";

interface OrderAddItemDrawerProps {
  entityId: Id<"work_orders"> | Id<"sales">;
  entityType?: "order" | "sale";
  orgId: Id<"organizations">;
  items: OrderItem[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderStatus?: string;
}

type Mode = "inventory" | "services" | "manual";

/**
 * Contenedor para añadir ítems a una orden o venta.
 * Cada modo vive en `./add-item/` y gestiona su propio estado; aquí solo se elige el modo.
 */
export function OrderAddItemDrawer({
  entityId,
  entityType = "order",
  orgId,
  items,
  open,
  onOpenChange,
  orderStatus,
}: OrderAddItemDrawerProps) {
  const [mode, setMode] = useState<Mode>("inventory");
  const target: ItemsTarget = { entityId, entityType, orgId, items, orderStatus };
  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Añadir ítem</DialogTitle>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(value) => setMode(value as Mode)} className="flex min-h-0 flex-1 flex-col gap-0">
          <DialogPanel className="grid content-start gap-6">
            <TabsList className="w-full">
              <TabsTab value="inventory">
                <Settings01Icon /> Inventario
              </TabsTab>
              <TabsTab value="services">
                <Briefcase01Icon /> Servicios
              </TabsTab>
              <TabsTab value="manual">
                <PencilEdit01Icon /> Manual
              </TabsTab>
            </TabsList>

            <TabsPanel value="inventory">
              <InventoryPicker target={target} onDone={close} />
            </TabsPanel>
            <TabsPanel value="services">
              <ServicePicker target={target} onDone={close} />
            </TabsPanel>
            <TabsPanel value="manual">
              <ManualItemForm target={target} onDone={close} />
            </TabsPanel>
          </DialogPanel>
        </Tabs>

        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" />}>Cerrar</DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
