"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Calendar01Icon } from "hugeicons-react";
import * as money from "@convex/lib/money";
import { creditDay } from "@convex/lib/credit";

const TERMS = [15, 30, 60, 90];

/** Mediodía del día elegido: así no cambia de fecha al guardarlo. */
function atNoon(date: Date) {
  const next = new Date(date);
  next.setHours(12, 0, 0, 0);
  return next;
}
const inDays = (days: number) => {
  const next = atNoon(new Date());
  next.setDate(next.getDate() + days);
  return next;
};

/** Cierra una orden con saldo (o cambia su vencimiento): pide la fecha límite de pago. */
export function CreditDialog({
  balance,
  current,
  onOpenChange,
  onConfirm,
}: {
  balance: number;
  current?: { dueDate: number; note?: string };
  onOpenChange: (open: boolean) => void;
  onConfirm: (credit: { dueDate: number; note?: string }) => void;
}) {
  const [date, setDate] = useState<Date>(() => (current ? atNoon(new Date(current.dueDate)) : inDays(30)));
  const [note, setNote] = useState(current?.note ?? "");
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogPopup>
        <AlertDialogHeader>
          <AlertDialogTitle>{current ? "Cambiar vencimiento" : "Cerrar a crédito"}</AlertDialogTitle>
          <AlertDialogDescription>
            Quedan <span className="font-semibold text-foreground">{money.format(balance)}</span> por cobrar.
            {!current && " La orden pasa al historial y se puede cobrar después."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-4 px-6 pb-4">
          <Field>
            <FieldLabel>Fecha límite de pago</FieldLabel>
            <div className="flex w-full flex-wrap gap-2">
              {TERMS.map((days) => (
                <Button
                  key={days}
                  type="button"
                  size="sm"
                  variant={creditDay(inDays(days).getTime()) === creditDay(date.getTime()) ? "default" : "outline"}
                  onClick={() => setDate(inDays(days))}
                >
                  {days} días
                </Button>
              ))}
            </div>
            <Popover>
              <PopoverTrigger
                render={
                  <Button type="button" variant="outline" className="w-full justify-start gap-2 font-normal">
                    <Calendar01Icon className="size-4 text-muted-foreground" />
                    {date.toLocaleDateString("es-EC", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })}
                  </Button>
                }
              />
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={date}
                  defaultMonth={date}
                  disabled={[{ before: today }]}
                  onSelect={(selected) => selected && setDate(atNoon(selected))}
                  captionLayout="dropdown"
                />
              </PopoverContent>
            </Popover>
          </Field>
          <Field>
            <FieldLabel>Nota (opcional)</FieldLabel>
            <Input value={note} onChange={(event) => setNote(event.target.value)} maxLength={140} placeholder="Ej. paga la institución a fin de mes" />
          </Field>
        </div>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" type="button">Cancelar</Button>} />
          <AlertDialogClose
            render={<Button type="button">{current ? "Guardar" : "Cerrar a crédito"}</Button>}
            onClick={() => onConfirm({ dueDate: date.getTime(), note: note.trim() || undefined })}
          />
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  );
}
