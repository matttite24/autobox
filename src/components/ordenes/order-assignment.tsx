"use client";

import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { toTimeInput } from "@/lib/format-delivery";
import { Calendar } from "@/components/ui/calendar";
import { Field, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Calendar01Icon, Clock01Icon } from "hugeicons-react";

const NONE = "__none__";
const NO_TIME = "__no_time__";

/** Horas de trabajo del taller, cada 30 minutos (07:00 a 20:00). */
const TIME_SLOTS = Array.from({ length: 27 }, (_, i) => {
  const minutes = 7 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
});

type AssignmentPatch = { assignedWorkerId?: Id<"clients"> | null; estimatedDeliveryDate?: number | null };

/** Técnico responsable y fecha estimada de entrega de una orden ya creada; cada cambio se guarda al instante. */
export function OrderAssignment({
  orderId,
  orgId,
  assignedWorkerId,
  estimatedDeliveryDate,
  disabled,
}: {
  orderId: Id<"work_orders">;
  orgId: Id<"organizations">;
  assignedWorkerId?: Id<"clients">;
  estimatedDeliveryDate?: number;
  disabled?: boolean;
}) {
  const assign = useMutation(api.work_orders.assignWorker);

  const save = async (patch: AssignmentPatch) => {
    try {
      await assign({ id: orderId, ...patch });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  return (
    <AssignmentFields
      orgId={orgId}
      assignedWorkerId={assignedWorkerId}
      estimatedDeliveryDate={estimatedDeliveryDate}
      disabled={disabled}
      onChange={save}
    />
  );
}

/** Campos de técnico, fecha y hora de entrega; no guardan nada: avisan el cambio con `onChange`. */
export function AssignmentFields({
  orgId,
  assignedWorkerId,
  estimatedDeliveryDate,
  disabled,
  onChange: save,
}: {
  orgId: Id<"organizations">;
  assignedWorkerId?: Id<"clients">;
  estimatedDeliveryDate?: number;
  disabled?: boolean;
  onChange: (patch: AssignmentPatch) => void;
}) {
  const workers = useQuery(api.clients.get, { orgId, type: "Trabajador" });

  const date = estimatedDeliveryDate ? new Date(estimatedDeliveryDate) : undefined;
  const savedTime = toTimeInput(estimatedDeliveryDate);
  // Si la hora guardada no cae en la rejilla de 30 min, se añade para no perderla
  const timeOptions = [
    { value: NO_TIME, label: "Sin hora" },
    ...[...new Set(savedTime ? [...TIME_SLOTS, savedTime] : TIME_SLOTS)].sort().map((slot) => ({ value: slot, label: slot })),
  ];

  /** Combina un día con una hora "HH:MM" (vacío = solo fecha, medianoche). */
  const withTime = (day: Date, hhmm: string) => {
    const next = new Date(day);
    const [hours, minutes] = hhmm ? hhmm.split(":").map(Number) : [0, 0];
    next.setHours(hours, minutes, 0, 0);
    return next.getTime();
  };
  const workerOptions = [
    { value: NONE, label: "Sin asignar" },
    ...(workers ?? []).map((w) => ({ value: w._id, label: `${w.name}${w.jobTitle ? ` — ${w.jobTitle}` : ""}` })),
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-[1fr_1fr_9rem]">
      <Field>
        <FieldLabel>Técnico asignado</FieldLabel>
        <Select
          value={assignedWorkerId ?? NONE}
          onValueChange={(value) => save({ assignedWorkerId: value && value !== NONE ? (value as Id<"clients">) : null })}
          items={workerOptions}
          disabled={disabled}
        >
          <SelectTrigger>
            <SelectValue placeholder="Sin asignar" />
          </SelectTrigger>
          <SelectContent>
            {workerOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field>
        <FieldLabel>Fecha de entrega</FieldLabel>
        <Popover>
          <PopoverTrigger
            render={
              <Button type="button" variant="outline" disabled={disabled} className="w-full min-w-0 justify-start gap-2 font-normal">
                <Calendar01Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className={date ? "truncate" : "truncate text-muted-foreground"}>
                  {date ? date.toLocaleDateString("es-EC", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }) : "Seleccionar fecha"}
                </span>
              </Button>
            }
          />
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              selected={date}
              onSelect={(selected) => selected && save({ estimatedDeliveryDate: withTime(selected, savedTime) })}
              captionLayout="dropdown"
            />
            {date && (
              <div className="border-t p-2">
                <Button type="button" variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => save({ estimatedDeliveryDate: null })}>
                  Quitar fecha
                </Button>
              </div>
            )}
          </PopoverContent>
        </Popover>
      </Field>

      <Field>
        <FieldLabel>Hora</FieldLabel>
        <Select
          value={date ? (savedTime || NO_TIME) : null}
          onValueChange={(value) => date && save({ estimatedDeliveryDate: withTime(date, value && value !== NO_TIME ? value : "") })}
          items={timeOptions}
          disabled={disabled || !date}
        >
          <SelectTrigger>
            <Clock01Icon className="size-4 shrink-0 text-muted-foreground" />
            <SelectValue placeholder="Sin hora" />
          </SelectTrigger>
          <SelectContent>
            {timeOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}
