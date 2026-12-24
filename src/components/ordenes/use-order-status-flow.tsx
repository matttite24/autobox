"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { ORDER_STATUS_LABELS } from "@/components/ordenes/order-status-badge";
import { CreditDialog } from "./credit-dialog";
import { StartRepairDialog, type StartRepairData } from "./start-repair-dialog";

type OrderStatus = "Pendiente" | "En Progreso" | "Listo" | "Entregado" | "Completada" | "Cancelada";

/** Orden en que avanza una orden de trabajo. */
const FLOW: OrderStatus[] = ["Pendiente", "En Progreso", "Listo", "Entregado", "Completada"];

type Confirm = "deliver" | "close" | null;

/**
 * Transiciones de estado de una orden desde el drawer: acción principal (avanzar), regresar a un paso anterior
 * y los diálogos de confirmación que cada paso necesita. El tablero usa el mismo `StartRepairDialog`.
 */
export function useOrderStatusFlow({
  orderId,
  status,
  assetLabel,
  balance,
}: {
  orderId: Id<"work_orders">;
  status: OrderStatus;
  assetLabel: string;
  balance: number;
}) {
  const updateStatus = useMutation(api.work_orders.updateStatus);
  const [startOpen, setStartOpen] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [revertTarget, setRevertTarget] = useState<OrderStatus | null>(null);

  const [creditOpen, setCreditOpen] = useState(false);

  const change = async (next: OrderStatus, extra: StartRepairData & { credit?: { dueDate: number; note?: string } } = {}) => {
    try {
      await updateStatus({ id: orderId, status: next, ...extra });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo cambiar el estado", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const index = FLOW.indexOf(status);
  // Una orden cerrada (Completada) ya no se reabre desde aquí
  const canRevert = index > 0 && status !== "Completada";

  const primary =
    status === "Pendiente"
      ? { label: "Iniciar reparación", target: "En Progreso" as OrderStatus, run: () => setStartOpen(true) }
      : status === "En Progreso"
        ? { label: "Marcar terminado", target: "Listo" as OrderStatus, run: () => change("Listo") }
        : status === "Listo"
          ? { label: `Entregar ${assetLabel.toLowerCase()}`, target: "Entregado" as OrderStatus, run: () => setConfirm("deliver") }
          : status === "Entregado"
            ? { label: "Cerrar orden", target: "Completada" as OrderStatus, run: () => (balance > 0 ? setCreditOpen(true) : setConfirm("close")) }
            : null;

  /** Pide confirmación para regresar a un paso anterior del flujo. */
  const revertTo = (target: OrderStatus) => {
    if (canRevert && FLOW.indexOf(target) < index) setRevertTarget(target);
  };

  const dialogs = (
    <>
      {/* Se montan al usarse: el tablero tiene un hook por tarjeta y no debe suscribirse a datos de más */}
      {startOpen && (
        <StartRepairDialog orderId={orderId} open onOpenChange={setStartOpen} onConfirm={(data) => change("En Progreso", data)} />
      )}

      {revertTarget !== null && (
        <AlertDialog open onOpenChange={(open) => !open && setRevertTarget(null)}>
          <AlertDialogPopup>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Regresar a {ORDER_STATUS_LABELS[revertTarget]}?</AlertDialogTitle>
              <AlertDialogDescription>
                La orden volverá a «{ORDER_STATUS_LABELS[revertTarget]}».
                {revertTarget === "Pendiente" && " Los productos de inventario se devolverán al almacén."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
              <AlertDialogClose
                render={<Button type="button">Sí, regresar</Button>}
                onClick={() => change(revertTarget)}
              />
            </AlertDialogFooter>
          </AlertDialogPopup>
        </AlertDialog>
      )}

      {creditOpen && (
        <CreditDialog balance={balance} onOpenChange={setCreditOpen} onConfirm={(credit) => change("Completada", { credit })} />
      )}

      {confirm !== null && (
      <AlertDialog open onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "close" ? "¿Cerrar orden?" : "¿Confirmar entrega?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "close"
                ? "La orden ya está entregada. Esta acción la deja como cerrada para que solo se vea en el historial."
                : balance > 0
                  ? `Queda saldo pendiente. Cóbralo ahora, o entrega el ${assetLabel.toLowerCase()} y cierra la orden a crédito.`
                  : `Se marcará que el ${assetLabel.toLowerCase()} se entregó al cliente.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
            <AlertDialogClose
              render={<Button type="button">{confirm === "close" ? "Sí, cerrar" : "Sí, entregar"}</Button>}
              onClick={() => change(confirm === "close" ? "Completada" : "Entregado")}
            />
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
      )}
    </>
  );

  return { primary, canRevert, revertTo, dialogs };
}
