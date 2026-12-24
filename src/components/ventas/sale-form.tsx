"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { ClientPicker, type ClientChoice } from "@/components/ventas/client-picker";
import {
  Drawer,
  DrawerClose,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
} from "@/components/ui/drawer";
import { toastManager } from "@/components/ui/toast";

/** Nueva venta: elegir al cliente la crea y abre. */
export function SaleForm({ open, onOpenChange, onSaleCreated }: { open: boolean; onOpenChange: (open: boolean) => void; onSaleCreated: (saleId: Id<"sales">) => void }) {
  const { orgId } = useOrg();
  const createSale = useMutation(api.sales.create);
  const [busy, setBusy] = useState(false);
  const [creatingClient, setCreatingClient] = useState(false);

  const create = async (choice: ClientChoice) => {
    if (!orgId || busy) return;
    setBusy(true);
    try {
      const saleId = await createSale({ orgId, ...choice });
      onOpenChange(false);
      onSaleCreated(saleId);
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo crear la venta", description: errorMessage(error, "Inténtalo de nuevo.") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer position="right" open={open} onOpenChange={onOpenChange}>
      <DrawerPopup variant="inset" className={creatingClient ? "pointer-events-none !opacity-0" : ""}>
        <DrawerHeader>
          <DrawerTitle>Nueva venta</DrawerTitle>
          <DrawerDescription>¿A nombre de quién?</DrawerDescription>
        </DrawerHeader>
        <DrawerPanel>
          <ClientPicker onPick={create} busy={busy} onCreating={setCreatingClient} />
        </DrawerPanel>
        <DrawerFooter className="shrink-0 flex-row justify-end border-t">
          <DrawerClose render={<Button type="button" variant="ghost">Cancelar</Button>} />
        </DrawerFooter>
      </DrawerPopup>
    </Drawer>
  );
}
