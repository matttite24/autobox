"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import * as money from "@convex/lib/money";
import { legacyInvoiceLines } from "@convex/lib/legacyMigration";
import { isReady } from "@convex/lib/legacyOrders";
import { purchaseTotals } from "@convex/lib/purchaseTax";
import { FacturarButton } from "@/components/facturacion/facturar-button";
import { useOrg } from "@/components/providers/org-provider";
import { usePeople } from "@/hooks/use-people";
import { SearchSelect } from "@/components/ui/search-select";
import { SelectField } from "@/components/ui/select-field";
import { LegacyMigrateDrawer } from "@/components/ordenes/legacy-migrate-dialog";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerDescription, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toastManager } from "@/components/ui/toast";

type Order = Doc<"legacy_orders">;

const day = (value: number) => format(value, "d MMM yyyy", { locale: es });

function Lines({ title, items }: { title: string; items: Order["items"] }) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{title}</h3>
      <ul className="divide-y divide-border/60">
        {items.map((item, index) => (
          <li key={index} className="flex items-start justify-between gap-3 py-2 text-sm">
            <span className="min-w-0">
              <span className="block">{item.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{item.quantity} {item.unit} × {money.format(item.unitPrice)}</span>
            </span>
            <span className="shrink-0 font-medium tabular-nums">{money.format(money.mul(item.unitPrice, item.quantity))}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Note({ title, text }: { title: string; text?: string }) {
  if (!text) return null;
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{title}</h3>
      <p className="whitespace-pre-wrap break-words text-sm">{text}</p>
    </section>
  );
}

function Replaced({ order }: { order: Order }) {
  const mark = useMutation(api.legacyOrders.markReplaced);
  const [number, setNumber] = useState("");

  const save = async (orderNumber?: number) => {
    try {
      await mark({ id: order._id, orderNumber });
      setNumber("");
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  if (order.replacedBy !== undefined) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
        <span>Reemplazada por la orden #{order.replacedBy}</span>
        <Button size="sm" variant="ghost" onClick={() => save()}>Quitar</Button>
      </div>
    );
  }
  if (order.closed) return null;
  return (
    <div className="flex items-center gap-2">
      <Input aria-label="Número de la orden nueva" inputMode="numeric" placeholder="Siguió en la orden N.º" value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ""))} />
      <Button size="sm" variant="outline" disabled={!number} onClick={() => save(Number(number))}>Marcar</Button>
    </div>
  );
}

const METHODS = [
  { value: "Efectivo", label: "Efectivo" },
  { value: "Tarjeta", label: "Tarjeta" },
  { value: "Transferencia", label: "Transferencia" },
] as const;

function Invoice({ order, onEditingClient }: { order: Order; onEditingClient: (editing: boolean) => void }) {
  const { orgId } = useOrg();
  const settings = useQuery(api.organizations.settings, { orgId: order.orgId });
  const clients = usePeople(!order.clientId && orgId);
  const setClient = useMutation(api.legacyOrders.setClient);
  const [method, setMethod] = useState<(typeof METHODS)[number]["value"]>("Efectivo");
  if (settings === undefined) return null;

  const taxRate = settings?.taxRate ?? 15;
  const { total } = purchaseTotals(legacyInvoiceLines(order.items, taxRate), taxRate);

  const assign = async (clientId: string) => {
    try {
      await setClient({ id: order._id, clientId: clientId as Id<"clients"> });
    } catch (error) {
      toastManager.add({ type: "error", title: "No se pudo guardar", description: errorMessage(error, "Inténtalo de nuevo.") });
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <FacturarButton
        key={order._id}
        orgId={order.orgId}
        sourceType="historica"
        sourceId={order._id}
        label={order.number}
        canEmit
        summary={[{ label: "Total con IVA", value: money.format(total) }]}
        payments={[{ method, amount: total }]}
        balance={0}
        metodo={method}
        onEditingClient={onEditingClient}
        extra={
          <div className="space-y-3">
            <p className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning-foreground">
              Antes de emitir, confirma que no se facturó en el sistema anterior. Pagado según ese sistema: {money.format(order.paid)}.
            </p>
            {!order.clientId && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">Cliente (en la orden antigua: {order.customerName || "sin nombre"})</p>
                <SearchSelect value="" onChange={assign} options={(clients ?? []).map((c) => ({ value: c._id, label: [c.name, c.documentId].filter(Boolean).join(" · ") }))} placeholder="Buscar cliente..." />
              </div>
            )}
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">Cómo se pagó</p>
              <SelectField label="Cómo se pagó" value={method} options={[...METHODS]} onChange={setMethod} />
            </div>
          </div>
        }
      />
    </div>
  );
}

/** Detalle de una orden del sistema anterior: solo se factura, se convierte o se marca como reemplazada. */
export function LegacyOrderSheet({ id, onClose }: { id: Id<"legacy_orders"> | null; onClose: () => void }) {
  // Se conserva la última mientras el panel anima su cierre
  const [shown, setShown] = useState(id);
  if (id && id !== shown) setShown(id);
  const [migrating, setMigrating] = useState(false);
  const [editingClient, setEditingClient] = useState(false);
  const order = useQuery(api.legacyOrders.get, shown ? { id: shown } : "skip");
  const balance = order ? money.sub(order.total, order.paid) : 0;

  return (
    <>
      <Drawer position="right" open={id !== null && !migrating} onOpenChange={(open) => !open && onClose()}>
        <DrawerPopup variant="straight" className={`w-full sm:max-w-xl ${editingClient ? "pointer-events-none !opacity-0" : ""}`}>
          <DrawerHeader className="shrink-0 border-b px-5 pt-6 pb-4 text-left">
            <div className="flex flex-wrap items-center gap-2">
              <DrawerTitle className="text-xl leading-tight">{order?.number ?? "Orden"}</DrawerTitle>
              <Badge variant="outline">Orden histórica</Badge>
            </div>
            <DrawerDescription>{order ? `${order.status} · ${day(order.date)}` : "Sistema anterior"}</DrawerDescription>
          </DrawerHeader>
          <DrawerPanel className="space-y-5 overflow-y-auto">
            {!order ? (
              <Skeleton className="h-32 w-full" />
            ) : (
              <>
                <dl className="space-y-1 text-sm">
                  {[
                    ["Cliente", order.customerName],
                    ["Vehículo", [order.vehicleName, order.plate].filter(Boolean).join(" · ")],
                    ["Kilometraje", order.mileage ? `${order.mileage.toLocaleString("en-US")} km` : ""],
                    ["Completada", order.completedAt ? day(order.completedAt) : ""],
                    ["Tipo", order.type ?? ""],
                  ]
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="text-right font-medium">{value}</dd>
                      </div>
                    ))}
                </dl>
                {!order.closed && order.replacedBy === undefined && (
                  <Button type="button" className="w-full" onClick={() => setMigrating(true)}>Convertir en orden actual</Button>
                )}
                {isReady(order.status) && order.replacedBy === undefined && <Invoice order={order} onEditingClient={setEditingClient} />}
                <Replaced order={order} />
                <Note title="Motivo de ingreso" text={order.reason} />
                <Lines title="Servicios" items={order.items.filter((i) => i.kind === "service")} />
                <Lines title="Repuestos" items={order.items.filter((i) => i.kind === "part")} />
                <Note title="Notas" text={order.notes} />
                <Note title="Datos de contrato" text={order.contract} />
                <dl className="space-y-1 rounded-lg border p-3 text-sm tabular-nums">
                  {[
                    ["Total", order.total],
                    ["Pagado", order.paid],
                    ["Saldo registrado", balance],
                  ].map(([label, value]) => (
                    <div key={label} className="flex justify-between">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="font-medium">{money.format(value as number)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
          </DrawerPanel>
        </DrawerPopup>
      </Drawer>
      {order && (
        <LegacyMigrateDrawer
          order={order}
          open={migrating}
          onClose={() => setMigrating(false)}
          onDone={() => {
            setMigrating(false);
            onClose();
          }}
        />
      )}
    </>
  );
}
