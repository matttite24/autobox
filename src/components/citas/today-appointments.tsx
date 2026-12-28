"use client";

import Link from "next/link";
import { useConvexAuth } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { useOrg } from "@/components/providers/org-provider";
import { ChevronRightIcon } from "@/components/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { todayKey } from "@/lib/format-day";

/** Lo que se espera hoy en el taller. Las canceladas no se listan; las atendidas quedan marcadas. */
export function TodayAppointments() {
  const { orgId } = useOrg();
  const { isAuthenticated } = useConvexAuth();
  const day = todayKey();
  const args = isAuthenticated && orgId ? { orgId, from: day, to: day } : "skip";
  const rows = useQuery(api.appointments.list, args);
  const appointments = rows?.filter((row) => row.status !== "cancelada");

  return (
    <section data-tour="inicio-citas" className="rounded-xl border bg-card">
      <div className="flex items-center justify-between gap-3 px-5 py-3">
        <h2 className="text-sm font-semibold">
          Citas de hoy
          {appointments && appointments.length > 0 && <span className="ml-2 font-normal tabular-nums text-muted-foreground">{appointments.length}</span>}
        </h2>
        <Link href="/citas" className="inline-flex items-center gap-1 rounded text-xs font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          Ver citas <ChevronRightIcon className="size-3.5" />
        </Link>
      </div>
      {appointments === undefined ? (
        <Skeleton className="mx-5 mb-4 h-10 rounded-lg" />
      ) : appointments.length === 0 ? (
        <p className="border-t px-5 py-4 text-sm text-muted-foreground">No hay citas para hoy.</p>
      ) : (
        <ul className="divide-y border-t">
          {appointments.map((row) => (
            <li key={row._id}>
              <Link href={row.workOrderId ? `/ordenes?orderId=${row.workOrderId}` : "/citas"} className="flex items-start gap-4 px-5 py-3 text-sm outline-none hover:bg-muted/40 focus-visible:bg-muted">
                <span className="w-14 shrink-0 font-semibold tabular-nums">{row.time ?? "—"}</span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-medium">
                    {row.clientName}
                    {row.vehicleLabel && <span className="font-normal text-muted-foreground"> · {row.vehicleLabel}{row.plate ? ` (${row.plate})` : ""}</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{row.reason}</span>
                </span>
                {row.status === "convertida" && <span className="shrink-0 text-xs font-medium text-success-foreground">Con orden</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
