"use client";

import { useState } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { usePeople } from "@/hooks/use-people";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type StartRepairData = {
  assignedWorkerId?: Id<"clients">;
  estimatedDeliveryDate?: number;
};

interface StartRepairDialogProps {
  orderId: Id<"work_orders">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (data: StartRepairData) => void | Promise<void>;
}

/** Confirmación de "iniciar reparación": técnico y fecha de entrega opcionales. Compartida por el tablero y el drawer. */
export function StartRepairDialog({ orderId, open, onOpenChange, onConfirm }: StartRepairDialogProps) {
  const { orgId } = useOrg();
  const workers = usePeople(orgId, { role: "Trabajador" });
  const shortages = useQuery(api.work_orders.stockShortages, open ? { id: orderId } : "skip");
  const hasShortage = (shortages?.length ?? 0) > 0;
  const [workerId, setWorkerId] = useState("");
  const [deliveryDate, setDeliveryDate] = useState<Date | undefined>(undefined);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setWorkerId("");
      setDeliveryDate(undefined);
    }
    onOpenChange(next);
  };

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Iniciar reparación?</AlertDialogTitle>
          <AlertDialogDescription>
            A partir de este momento los repuestos y productos añadidos a la orden se descontarán del inventario
            automáticamente. Si regresas la orden a Recepción, vuelven al almacén.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="px-6 pb-4 space-y-4">
          {hasShortage && (
            <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/8 p-3 text-sm">
              <p className="font-medium text-destructive-foreground">No hay stock suficiente para iniciar</p>
              <ul className="mt-1 space-y-0.5 text-xs text-destructive-foreground">
                {shortages?.map((item) => (
                  <li key={item.name}>
                    {item.name}: disponible {item.available}, requerido {item.required}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">
                Repón el inventario, quita o reduce esos ítems de la orden, o permite stock negativo en Ajustes.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="worker-select" className="text-sm font-medium">
              Técnico asignado <span className="text-muted-foreground font-normal">(opcional)</span>
            </Label>
            <Select
              value={workerId || null}
              onValueChange={(val) => setWorkerId((val as string | null) ?? "")}
              items={[
                { value: "", label: "Sin asignar" },
                ...(workers ?? []).map((w) => ({ value: w._id, label: `${w.name}${w.jobTitle ? ` — ${w.jobTitle}` : ""}` })),
              ]}
            >
              <SelectTrigger id="worker-select">
                <SelectValue placeholder="Sin asignar" />
              </SelectTrigger>
              <SelectContent>
                {workers?.map((w) => (
                  <SelectItem key={w._id} value={w._id}>
                    {w.name}{w.jobTitle ? ` — ${w.jobTitle}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm font-medium">
              Fecha estimada de entrega <span className="text-muted-foreground font-normal">(opcional)</span>
            </Label>
            <Popover>
              <PopoverTrigger
                render={
                  <Button variant="outline" type="button" className="w-full justify-start text-left font-normal">
                    <span className={deliveryDate ? "" : "text-muted-foreground"}>
                      {deliveryDate
                        ? deliveryDate.toLocaleDateString("es-EC", { day: "2-digit", month: "long", year: "numeric" })
                        : "Seleccionar fecha"}
                    </span>
                  </Button>
                }
              />
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={deliveryDate}
                  onSelect={setDeliveryDate}
                  disabled={(date) => date < new Date(new Date().setHours(0, 0, 0, 0))}
                  captionLayout="dropdown"
                />
              </PopoverContent>
            </Popover>
          </div>
        </div>

        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
          <AlertDialogClose
            render={<Button type="button" disabled={hasShortage}>Sí, iniciar reparación</Button>}
            onClick={() =>
              onConfirm({
                assignedWorkerId: workerId ? (workerId as Id<"clients">) : undefined,
                estimatedDeliveryDate: deliveryDate ? deliveryDate.getTime() : undefined,
              })
            }
          />
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
