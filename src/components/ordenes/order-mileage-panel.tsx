"use client";

import { useState } from "react";
import Image from "next/image";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ordenes/number-input";
import { Label } from "@/components/ui/label";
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
import { AlertCircleIcon, TrashIcon, PencilIcon } from "@/components/icons";

interface OrderMileagePanelProps {
  orderId: Id<"work_orders">;
  currentMileage?: number;
  nextMileage?: number;
  disabled?: boolean;
}

const defaultNext = (currentMileage?: number, nextMileage?: number) =>
  nextMileage ?? (currentMileage !== undefined ? currentMileage + 5000 : "");

export function OrderMileagePanel({ orderId, currentMileage, nextMileage, disabled }: OrderMileagePanelProps) {
  const updateMileage = useMutation(api.work_orders.updateMileage);

  const [newCurrentMileage, setNewCurrentMileage] = useState<string | number>(currentMileage ?? "");
  const [newNextMileage, setNewNextMileage] = useState<string | number>(defaultNext(currentMileage, nextMileage));
  const [isEditingCurrent, setIsEditingCurrent] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const handleAdd = (amount: number) => {
    const base = Number(newCurrentMileage) || currentMileage || 0;
    setNewNextMileage(base + amount);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedNext = Number(newNextMileage) || undefined;
    const parsedCurrent = Number(newCurrentMileage) || undefined;

    if (parsedNext === undefined && parsedCurrent === undefined) return;

    try {
      await updateMileage({ id: orderId, mileage: parsedCurrent, nextMileage: parsedNext });
      toastManager.add({ type: "success", title: "Actualizado", description: "Kilometraje guardado correctamente." });
      setIsEditingCurrent(false);
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo actualizar el kilometraje", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const handleDeleteReminder = async () => {
    try {
      await updateMileage({ id: orderId, clearNextMileage: true });
      setNewNextMileage("");
      setConfirmDeleteOpen(false);
      toastManager.add({ type: "success", title: "Eliminado", description: "Recordatorio removido." });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo eliminar el recordatorio", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  return (
    <form onSubmit={handleSave} className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <div className="grid content-start gap-6">
        <div className="bg-muted/40 p-4 rounded-xl border border-border/50 flex flex-col gap-2">
          <div className="flex justify-between items-center">
            <Label>Kilometraje actual</Label>
            {!isEditingCurrent && !disabled && (
              <Button type="button" variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setIsEditingCurrent(true)}>
                <PencilIcon className="h-3 w-3" /> Editar
              </Button>
            )}
          </div>

          {isEditingCurrent ? (
            <NumberInput
              min={0}
              placeholder="Ej. 50000"
              value={newCurrentMileage}
              onValueChange={(v) => setNewCurrentMileage(String(v))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setIsEditingCurrent(false);
                }
              }}
              autoFocus
            />
          ) : (
            <span className="text-2xl font-bold font-mono">
              {currentMileage !== undefined ? `${currentMileage.toLocaleString("en-US")} km` : "--"}
            </span>
          )}
        </div>

        <div className="space-y-3">
          <Label>Próximo cambio de aceite a los (km)</Label>
          <NumberInput min={Number(newCurrentMileage) || 0} step={100} value={newNextMileage} onValueChange={(v) => setNewNextMileage(String(v))} />
          <div className="flex gap-2 pt-1">
            <Button type="button" variant="secondary" size="sm" className="flex-1" onClick={() => handleAdd(3000)} disabled={disabled}>+3,000</Button>
            <Button type="button" variant="secondary" size="sm" className="flex-1" onClick={() => handleAdd(5000)} disabled={disabled}>+5,000</Button>
            <Button type="button" variant="secondary" size="sm" className="flex-1" onClick={() => handleAdd(10000)} disabled={disabled}>+10,000</Button>
          </div>
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <AlertCircleIcon className="h-3 w-3" />
            Se usa para notificar al cliente sobre su próximo servicio.
          </p>
        </div>

        <Button type="submit" className="w-full" disabled={disabled}>Guardar cambios</Button>
      </div>

      <div className="space-y-3">
        <h4 className="font-medium text-sm">Servicio programado</h4>
        {nextMileage !== undefined ? (
          <div className="flex justify-between items-center p-3 bg-warning/8 border border-warning/20 rounded-md">
            <div className="flex flex-col">
              <span className="font-medium text-sm text-warning-foreground">Próximo cambio de aceite</span>
              <span className="text-xs font-medium text-warning-foreground mt-0.5">
                A los {nextMileage.toLocaleString("en-US")} km
              </span>
            </div>
            {!disabled && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-destructive-foreground hover:bg-destructive/10 shrink-0"
                aria-label="Eliminar recordatorio"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <TrashIcon className="h-4 w-4" />
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
            <Image src="/Dummies/Oil%20Change.avif" alt="" width={96} height={96} unoptimized />
            <p>No hay un cambio de aceite programado.</p>
          </div>
        )}
      </div>

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar este recordatorio?</AlertDialogTitle>
            <AlertDialogDescription>
              El cliente ya no será notificado sobre el próximo cambio de aceite de esta orden.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
            <Button type="button" variant="destructive" onClick={handleDeleteReminder}>Eliminar</Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </form>
  );
}
