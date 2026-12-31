"use client";

import { useState } from "react";
import Link from "next/link";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { es } from "date-fns/locale";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/_generated/api";
import { AppHeader } from "@/components/app-header";
import { AppointmentForm, type AppointmentDraft } from "@/components/citas/appointment-form";
import { OrdenForm, type OrderPrefill } from "@/components/ordenes/orden-form";
import { useOrg } from "@/components/providers/org-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { ChevronLeftIcon, ChevronRightIcon, PencilIcon, PhoneIcon, PlusIcon, CloseIcon, UndoIcon } from "@/components/icons";
import { useDeferredOpen } from "@/hooks/use-deferred-open";
import { useStableQuery } from "@/hooks/use-stable-query";
import { todayKey as today } from "@/lib/format-day";
import { CITAS_TOUR } from "@/lib/tours";
import { cn } from "@/lib/utils";

type Appointment = FunctionReturnType<typeof api.appointments.list>[number];

const toDay = (date: Date) => format(date, "yyyy-MM-dd");
const monday = (day: string) => startOfWeek(parseISO(day), { weekStartsOn: 1 });

/** Se monta cerrado y abre enseguida, para que el panel entre con animación. */
function ConvertForm({ open, prefill, onClose }: { open: boolean; prefill: OrderPrefill; onClose: () => void }) {
  return <OrdenForm trigger={null} open={useDeferredOpen(open) ?? false} onOpenChange={(next) => !next && onClose()} prefill={prefill} />;
}

export default function CitasPage() {
  const { orgId } = useOrg();
  const setStatus = useMutation(api.appointments.setStatus);
  const [weekStart, setWeekStart] = useState(() => monday(today()));
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const rows = useStableQuery(api.appointments.list, orgId ? { orgId, from: toDay(days[0]), to: toDay(days[6]) } : "skip");
  const overdue = useQuery(api.appointments.overdue, orgId ? { orgId, today: today() } : "skip");

  // Lunes a viernes; sábado y domingo solo aparecen si tienen citas, para que ninguna quede oculta
  const visibleDays = days.filter((date, i) => i < 5 || rows?.some((row) => row.date === toDay(date)));

  const [draft, setDraft] = useState<AppointmentDraft>(() => ({ date: today() }));
  const [editing, setEditing] = useState(false);
  const [prefill, setPrefill] = useState<OrderPrefill | null>(null);
  const [converting, setConverting] = useState(false);

  const openForm = (next: AppointmentDraft) => {
    setDraft(next);
    setEditing(true);
  };
  const edit = (row: Appointment) => openForm({ id: row._id, date: row.date, time: row.time, clientId: row.clientId, vehicleId: row.vehicleId, clientName: row.clientName, phone: row.phone, reason: row.reason });
  const convert = (row: Appointment) => {
    setPrefill({ appointmentId: row._id, clientId: row.clientId, clientName: row.clientName, vehicleId: row.vehicleId, reasons: row.reason.split("\n").map((line) => line.trim()).filter(Boolean) });
    setConverting(true);
  };
  const changeStatus = async (row: Appointment, status: "pendiente" | "cancelada") => {
    try {
      await setStatus({ id: row._id, status });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo actualizar la cita", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  const card = (row: Appointment) => {
    const pending = row.status === "pendiente";
    return (
      <article key={row._id} className={cn("overflow-hidden rounded-xl border text-sm", pending ? "bg-card shadow-xs/5" : "bg-muted/40 text-muted-foreground")}>
        {/* 1 · Cuándo, con las acciones secundarias */}
        <div className="flex min-h-9 items-center justify-between gap-1 border-b py-1 pl-3 pr-1.5">
          <p className={cn("text-sm font-semibold tabular-nums", !row.time && "text-xs font-medium text-muted-foreground")}>{row.time ?? "Sin hora"}</p>
          {pending ? (
            <div className="flex items-center">
              <Button size="icon-xs" variant="ghost" aria-label="Editar cita" title="Editar" onClick={() => edit(row)}><PencilIcon /></Button>
              <Button size="icon-xs" variant="ghost" aria-label="Cancelar cita" title="Cancelar cita" onClick={() => changeStatus(row, "cancelada")}><CloseIcon /></Button>
            </div>
          ) : (
            <span className="pr-1.5 text-xs font-medium">{row.status === "cancelada" ? "Cancelada" : "Con orden"}</span>
          )}
        </div>

        <div className="space-y-2 p-3">
          {/* 2 · Quién y con qué vehículo */}
          <div className="space-y-1">
            <p className={cn("line-clamp-2 break-words font-semibold leading-snug", row.status === "cancelada" && "line-through")}>{row.clientName}</p>
            {row.vehicleLabel && <p className="break-words text-xs text-muted-foreground">{row.vehicleLabel}</p>}
            {row.plate && <Badge variant="outline" className="tabular-nums">{row.plate}</Badge>}
          </div>
          {/* 3 · Para qué viene */}
          <p className="line-clamp-3 whitespace-pre-line break-words rounded-lg bg-muted/60 px-2 py-1.5 text-xs">{row.reason}</p>
          {/* 4 · Cómo contactarlo */}
          {row.phone && (
            <a href={`tel:${row.phone}`} className="flex items-center gap-1.5 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
              <PhoneIcon className="size-3.5 shrink-0" /> {row.phone}
            </a>
          )}
          {pending && <Button size="xs" variant="outline" className="w-full" onClick={() => convert(row)}>Crear orden</Button>}
          {row.status === "cancelada" && (
            <Button size="xs" variant="ghost" className="w-full" onClick={() => changeStatus(row, "pendiente")}><UndoIcon /> Reactivar</Button>
          )}
          {row.status === "convertida" && (
            <Button size="xs" variant="ghost" className="w-full" render={<Link href={`/ordenes?orderId=${row.workOrderId}`} />}>Ver orden</Button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <AppHeader tour={CITAS_TOUR} title="Citas" stacked>
        <Button size="sm" data-tour="cita-nueva" onClick={() => openForm({ date: today() })} aria-label="Nueva cita">
          <PlusIcon className="size-4" />
          <span className="hidden sm:inline">Nueva cita</span>
        </Button>
      </AppHeader>

      <div data-tour="cita-semana" className="flex flex-wrap items-center gap-2 px-4 pt-3 sm:px-6">
        <Button size="icon-sm" variant="outline" aria-label="Semana anterior" onClick={() => setWeekStart(addDays(weekStart, -7))}><ChevronLeftIcon /></Button>
        <Button size="sm" variant="outline" onClick={() => setWeekStart(monday(today()))}>Hoy</Button>
        <Button size="icon-sm" variant="outline" aria-label="Semana siguiente" onClick={() => setWeekStart(addDays(weekStart, 7))}><ChevronRightIcon /></Button>
        <p className="text-sm font-medium">{format(days[0], "d MMM", { locale: es })} – {format(visibleDays[visibleDays.length - 1], "d MMM yyyy", { locale: es })}</p>
      </div>

      {overdue && overdue.length > 0 && (
        <div data-tour="cita-vencidas" className="mx-4 mt-3 rounded-xl border border-warning/32 bg-warning/4 p-3 sm:mx-6">
          <p className="text-sm font-medium">Sin atender de días anteriores ({overdue.length})</p>
          <div className="mt-2 flex gap-2 overflow-x-auto">
            {overdue.map((row) => (
              <button key={row._id} type="button" onClick={() => edit(row)} className="shrink-0 rounded-lg border bg-card px-3 py-1.5 text-left text-xs outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring">
                <span className="font-medium">{format(parseISO(row.date), "EEE d MMM", { locale: es })}</span> · {row.clientName}
              </button>
            ))}
          </div>
        </div>
      )}

      <main data-tour="cita-dias" className="min-h-0 flex-1 overflow-auto p-4 sm:px-6">
        {rows === undefined ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(var(--days),minmax(10rem,1fr))]" style={{ "--days": visibleDays.length } as React.CSSProperties}>
            {visibleDays.map((date) => {
              const day = toDay(date);
              const items = rows.filter((row) => row.date === day);
              const pending = items.filter((row) => row.status === "pendiente").length;
              const isToday = day === today();
              return (
                <section key={day} aria-label={format(date, "EEEE d 'de' MMMM", { locale: es })} className="min-w-0 space-y-2">
                  <header className={cn("flex items-center justify-between gap-1 rounded-lg px-2 py-1.5", isToday ? "bg-primary text-primary-foreground" : "bg-muted")}>
                    <p className="truncate text-sm font-semibold capitalize">{format(date, "EEE d", { locale: es })}</p>
                    <div className="flex items-center gap-1">
                      {pending > 0 && <span className="text-xs tabular-nums">{pending}</span>}
                      <Button size="icon-xs" variant="ghost" className={cn(isToday && "text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground")} aria-label={`Agendar el ${format(date, "d 'de' MMMM", { locale: es })}`} onClick={() => openForm({ date: day })}><PlusIcon /></Button>
                    </div>
                  </header>
                  {items.map(card)}
                  {items.length === 0 && <p className="px-2 text-xs text-muted-foreground">Sin citas</p>}
                </section>
              );
            })}
          </div>
        )}
      </main>

      <AppointmentForm open={editing} draft={draft} onClose={() => setEditing(false)} />
      {prefill && <ConvertForm key={prefill.appointmentId} open={converting} prefill={prefill} onClose={() => setConverting(false)} />}
    </div>
  );
}
