"use client";

import { useState, useMemo } from "react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import * as money from "@convex/lib/money";

const RANGES = [
  { label: "7 días", days: 7 },
  { label: "14 días", days: 14 },
  { label: "30 días", days: 30 },
] as const;

// Colores de las series: tokens del tema, no valores fijos
const SERIES = {
  ventas: { name: "Ventas", color: "var(--info)" },
  ordenes: { name: "Órdenes", color: "var(--chart-2)" },
} as const;

// Alturas fijas del esqueleto de carga (un valor aleatorio en el render cambia en cada pintado)
const SKELETON_HEIGHTS = [45, 62, 38, 70, 52, 80, 44, 66, 58, 74, 40, 68, 50, 76, 48];

function formatCurrency(v: number) {
  return money.format(v);
}

function shortDate(dateStr: string) {
  // "2026-06-23" → "Jun 23"
  const [, m, d] = dateStr.split("-");
  const months = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];
  return `${months[parseInt(m) - 1]} ${parseInt(d)}`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string }>;
  label?: string;
}

function CustomTooltip({ active, payload, label }: CustomTooltipProps) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s, p) => s + (p.value ?? 0), 0);
  return (
    <div className="rounded-xl border bg-popover px-3 py-2.5 shadow-lg text-sm min-w-[160px]">
      <p className="font-semibold text-foreground mb-2">{label}</p>
      {payload.map((p) => (
        <div key={p.name} className="flex justify-between gap-4 text-xs">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block size-2 rounded-full" style={{ backgroundColor: p.color }} />
            {p.name}
          </span>
          <span className="font-medium tabular-nums">{formatCurrency(p.value)}</span>
        </div>
      ))}
      {payload.length > 1 && (
        <div className="flex justify-between gap-4 text-xs border-t mt-1.5 pt-1.5">
          <span className="text-muted-foreground font-medium">Total</span>
          <span className="font-semibold tabular-nums">{formatCurrency(total)}</span>
        </div>
      )}
    </div>
  );
}

export function RevenueChart({ orgId }: { orgId: Id<"organizations"> }) {
  const [days, setDays] = useState<7 | 14 | 30>(14);

  // Los días se cuentan en hora local: una venta de las 20:00 en Ecuador no pasa al día siguiente
  const { from, to, tzOffset } = useMemo(() => {
    const end = new Date();
    end.setHours(24, 0, 0, 0); // medianoche que cierra hoy (exclusiva)
    const to = end.getTime();
    return { from: to - days * 86_400_000, to, tzOffset: end.getTimezoneOffset() };
  }, [days]);

  const data = useQuery(api.reports.dailyRevenue, { orgId, from, to, tzOffset });

  const totals = useMemo(() => {
    if (!data) return { ventas: 0, ordenes: 0, total: 0 };
    return data.reduce(
      (acc, d) => ({
        ventas: acc.ventas + d.ventas,
        ordenes: acc.ordenes + d.ordenes,
        total: acc.total + d.total,
      }),
      { ventas: 0, ordenes: 0, total: 0 }
    );
  }, [data]);

  const chartData = useMemo(
    () => (data ?? []).map((d) => ({ ...d, date: shortDate(d.date) })),
    [data]
  );

  return (
    <section className="space-y-4" aria-labelledby="revenue-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id="revenue-title" className="text-base font-semibold">Ingresos por día</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Ventas completadas y órdenes de trabajo cerradas, sin IVA</p>
        </div>
        <ToggleGroup value={[String(days)]} onValueChange={(value) => value[0] && setDays(Number(value[0]) as 7 | 14 | 30)} aria-label="Rango de días">
          {RANGES.map((range) => (
            <ToggleGroupItem key={range.days} variant="outline" size="sm" value={String(range.days)}>
              {range.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {/* Resumen del rango: leyenda y total en una sola línea */}
      <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
        {([
          ["ventas", totals.ventas],
          ["ordenes", totals.ordenes],
        ] as const).map(([key, value]) => (
          <div key={key} className="flex items-center gap-2">
            <span className="size-2 rounded-full" style={{ backgroundColor: SERIES[key].color }} aria-hidden="true" />
            <dt className="text-muted-foreground">{SERIES[key].name}</dt>
            <dd className="font-medium tabular-nums">{data === undefined ? "…" : formatCurrency(value)}</dd>
          </div>
        ))}
        <div className="flex items-baseline gap-2">
          <dt className="text-muted-foreground">Total</dt>
          <dd className="text-base font-semibold tabular-nums">{data === undefined ? "…" : formatCurrency(totals.total)}</dd>
        </div>
      </dl>

      <div className="h-56" role="img" aria-label={`Ingresos de los últimos ${days} días: ${formatCurrency(totals.total)} en total`}>
        {data === undefined ? (
          <div className="flex h-full items-end gap-1.5 px-2">
            {SKELETON_HEIGHTS.slice(0, days > 14 ? 15 : days).map((height, i) => (
              <div key={i} className="flex-1 animate-pulse rounded-t bg-muted" style={{ height: `${height}%` }} />
            ))}
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} barCategoryGap="30%" barGap={2}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" className="stroke-border" />
              <XAxis
                dataKey="date"
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                interval={days === 30 ? 4 : days === 14 ? 1 : 0}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `$${v}`}
                width={52}
              />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: "var(--muted)", opacity: 0.6 }} />
              <Bar dataKey="ventas" name={SERIES.ventas.name} fill={SERIES.ventas.color} radius={[4, 4, 0, 0]} />
              <Bar dataKey="ordenes" name={SERIES.ordenes.name} fill={SERIES.ordenes.color} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
