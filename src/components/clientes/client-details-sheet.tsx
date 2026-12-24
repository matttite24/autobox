"use client";

import { LegacyOrdersSection } from "@/components/ordenes/legacy-orders-section";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import { ClienteForm, ClientDoc } from "./cliente-form";
import { useOrg } from "@/components/providers/org-provider";
import {
  Drawer,
  DrawerClose,
  DrawerFooter,
  DrawerHeader,
  DrawerPanel,
  DrawerPopup,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CallIcon, Cancel01Icon, Mail01Icon, PencilEdit01Icon, PlusSignIcon, WhatsappIcon } from "hugeicons-react";
import * as money from "@convex/lib/money";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import { docLabel } from "@convex/lib/stockMovement";
import { OrdenForm } from "@/components/ordenes/orden-form";
import { VehiculoForm } from "@/components/vehiculos/vehiculo-form";
import { ORDER_STATUS_ACCENT, ORDER_STATUS_LABELS } from "@/components/ordenes/order-status-badge";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { cn } from "@/lib/utils";

interface ClientDetailsSheetProps {
  client: ClientDoc | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Estado de una orden o venta como punto de color y texto (los mismos nombres que en el Tablero). */
function StatusDot({ status, order }: { status: string; order: boolean }) {
  const dot =
    status === "Completada" ? "bg-success" : status === "Cancelada" ? "bg-destructive" : order ? (ORDER_STATUS_ACCENT[status] ?? "bg-muted-foreground") : "bg-muted-foreground";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" />
      {status === "Cancelada" ? "Anulada" : order ? (ORDER_STATUS_LABELS[status] ?? status) : status}
    </span>
  );
}

export function ClientDetailsSheet({ client, open, onOpenChange }: ClientDetailsSheetProps) {
  const { orgId } = useOrg();
  const config = useAssetConfig();
  const router = useRouter();

  // Panel hijo abierto (editar, vehículo u orden): este se oculta para que no se encimen
  const [childOpen, setChildOpen] = useState(false);
  const [newOrder, setNewOrder] = useState<{ open: boolean; prefill?: { clientId: Id<"clients">; clientName: string; vehicleId: Id<"vehicles">; mileage?: number } }>({ open: false });

  // Si la persona se eliminó desde su formulario, este ya no existe para avisar que se cerró
  if (!client && childOpen) setChildOpen(false);

  const roles = client ? (client.roles?.length ? client.roles : [client.type ?? "Cliente"]) : [];
  const isCliente = roles.includes("Cliente");
  const isTrabajador = roles.includes("Trabajador");
  const isProveedor = roles.includes("Proveedor");

  // Solo se consulta lo del cliente con el panel abierto
  const vehicles = useQuery(api.vehicles.getByClient, open && client && orgId && isCliente ? { orgId, clientId: client._id } : "skip");
  const stats = useQuery(api.clients.getProfileStats, open && client && isCliente ? { id: client._id } : "skip") ?? undefined;
  const purchases = useQuery(api.purchases.bySupplier, open && client && isProveedor ? { supplierId: client._id } : "skip") ?? undefined;
  const legacy = useQuery(api.legacyOrders.byClient, open && client && isCliente ? { clientId: client._id } : "skip");

  const phoneDigits = client?.phone?.replace(/\D/g, "");
  const whatsapp = phoneDigits ? `https://wa.me/${phoneDigits.replace(/^0/, "593")}` : null;
  // La última visita puede estar en el historial del sistema anterior
  const lastVisit = Math.max(stats?.recent[0]?.at ?? 0, ...(legacy ?? []).map((o) => o.date)) || undefined;

  // Datos del registro: solo lo que tiene valor; lo que falta se resume en un aviso con acción
  const details = client
    ? [
        { label: "RUC / CI", value: client.documentId, mono: true },
        { label: "Empresa", value: client.company },
        { label: "Dirección", value: client.address },
        ...(isTrabajador
          ? [
              { label: "Cargo", value: client.jobTitle },
              { label: "Sueldo base", value: client.baseSalary ? money.format(client.baseSalary) : undefined },
              // Se guarda como día en UTC: mostrarlo en hora local restaba un día
              { label: "Ingreso", value: client.hireDate ? new Date(client.hireDate).toLocaleDateString("es-EC", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }) : undefined },
              { label: "Estado laboral", value: client.employmentStatus },
            ]
          : []),
      ]
    : [];
  const missing = client ? [!client.phone && "teléfono", !client.email && "correo", !client.documentId && "RUC/CI"].filter(Boolean) as string[] : [];

  return (
    <Drawer position="right" open={open} onOpenChange={onOpenChange}>
      <DrawerPopup variant="straight" className={cn("w-full sm:max-w-xl", (childOpen || newOrder.open) && "pointer-events-none !opacity-0")}>
        {client && (
          <>
            <DrawerHeader className="shrink-0 gap-3 px-6 pb-3 pt-4 text-left">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <DrawerTitle className="text-lg">{client.name}</DrawerTitle>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {roles.map((role) => (
                      <Badge key={role} variant={role === "Cliente" ? "secondary" : role === "Proveedor" ? "info" : "outline"} size="sm">{role}</Badge>
                    ))}
                    {client.jobTitle && <span className="text-xs text-muted-foreground">{client.jobTitle}</span>}
                    {client.company && <span className="text-xs text-muted-foreground">· {client.company}</span>}
                  </div>
                </div>
                <DrawerClose render={<Button type="button" variant="ghost" size="icon" aria-label="Cerrar panel" className="text-muted-foreground" />}>
                  <Cancel01Icon className="size-5" />
                </DrawerClose>
              </div>

              {/* Cómo contactarlo: un clic, sin copiar el número */}
              {(client.phone || client.email) && (
                <div className="flex flex-wrap gap-2">
                  {client.phone && (
                    <a href={`tel:${client.phone}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                      <CallIcon className="size-4" aria-hidden="true" />
                      <span className="tabular-nums">{client.phone}</span>
                    </a>
                  )}
                  {whatsapp && (
                    <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })} aria-label={`Escribir por WhatsApp a ${client.name}`}>
                      <WhatsappIcon className="size-4 text-success-foreground" aria-hidden="true" />
                      WhatsApp
                    </a>
                  )}
                  {client.email && (
                    <a href={`mailto:${client.email}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                      <Mail01Icon className="size-4" aria-hidden="true" />
                      <span className="max-w-48 truncate">{client.email}</span>
                    </a>
                  )}
                </div>
              )}
            </DrawerHeader>

            {/* Resumen de actividad (clientes): lo primero que se pregunta al atenderlo */}
            {isCliente && (
              <dl className="grid shrink-0 grid-cols-4 gap-4 border-y px-6 py-3">
                {[
                  { label: "Órdenes", value: stats?.orders },
                  { label: "Ventas", value: stats?.sales },
                  { label: "Total", value: stats ? money.format(stats.billed) : undefined },
                  { label: "Por cobrar", value: stats ? money.format(stats.balance) : undefined, warn: (stats?.balance ?? 0) > 0 },
                ].map((stat) => (
                  <div key={stat.label}>
                    <dt className="text-2xs text-muted-foreground">{stat.label}</dt>
                    <dd className={cn("mt-0.5 text-base font-semibold tabular-nums", stat.warn && "text-warning-foreground")}>
                      {stat.value === undefined ? <Skeleton className="h-5 w-12" /> : stat.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}

            <Tabs key={client._id} defaultValue={isCliente ? "actividad" : isProveedor ? "compras" : "datos"} className="flex min-h-0 flex-1 flex-col gap-0">
              <TabsList variant="underline" className="w-full shrink-0 justify-start bg-muted/72 px-4 *:data-active:font-semibold">
                {isCliente && (
                  <TabsTab value="actividad" className="grow-0">
                    Actividad
                    {stats && stats.recent.length > 0 && <Badge variant="secondary" size="sm" className="tabular-nums">{stats.recent.length}</Badge>}
                  </TabsTab>
                )}
                {isCliente && (
                  <TabsTab value="vehiculos" className="grow-0">
                    {config.assetLabelPlural}
                    <Badge variant="secondary" size="sm" className="tabular-nums">{vehicles?.length ?? 0}</Badge>
                  </TabsTab>
                )}
                {isProveedor && (
                  <TabsTab value="compras" className="grow-0">
                    Compras
                    <Badge variant="secondary" size="sm" className="tabular-nums">{purchases?.count ?? 0}</Badge>
                  </TabsTab>
                )}
                <TabsTab value="datos" className="grow-0">Datos</TabsTab>
              </TabsList>

              {isCliente && (
                <TabsPanel value="actividad" className="flex min-h-0 flex-col">
                  <DrawerPanel className="overflow-y-auto !pt-2">
                    {stats === undefined ? (
                      <div className="space-y-2">
                        <Skeleton className="h-12 w-full" />
                        <Skeleton className="h-12 w-full" />
                      </div>
                    ) : stats.recent.length === 0 && !legacy?.length ? (
                      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-sm text-muted-foreground">Aún no tiene órdenes ni ventas.</p>
                    ) : (
                      <>
                        {lastVisit && <p className="pb-2 text-xs text-muted-foreground">Última visita: {format(lastVisit, "d MMM yyyy", { locale: es })}</p>}
                        <ul className="divide-y divide-border/60">
                          {stats.recent.map((item) => (
                            <li key={item._id}>
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenChange(false);
                                  // Las órdenes en curso se abren en el Tablero; las cerradas, en el historial
                                  const active = item.status !== "Completada";
                                  router.push(item.kind === "venta" ? `/ventas?saleId=${item._id}` : `${active ? "/ordenes" : "/ordenes/historial"}?orderId=${item._id}`);
                                }}
                                className="flex w-full items-center gap-3 px-1 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                    <span className="text-sm font-semibold">{item.kind === "venta" ? docLabel("VTA", item.number) : `#${item.number ?? "?"}`}</span>
                                    <StatusDot status={item.status} order={item.kind === "orden"} />
                                  </span>
                                  <span className="mt-0.5 block text-xs text-muted-foreground">{format(item.at, "d MMM yyyy", { locale: es })}</span>
                                </span>
                                <span className="text-sm font-medium tabular-nums">{money.format(item.total)}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    <LegacyOrdersSection clientId={client._id} />
                  </DrawerPanel>
                </TabsPanel>
              )}

              {isCliente && (
                <TabsPanel value="vehiculos" className="flex min-h-0 flex-col">
                  <DrawerPanel className="overflow-y-auto !pt-2">
                    <div className="flex justify-end pb-2">
                      <VehiculoForm
                        defaultClient={{ _id: client._id, name: client.name }}
                        onOpenChange={setChildOpen}
                        trigger={
                          <Button type="button" variant="outline" size="sm" className="gap-1.5">
                            <PlusSignIcon className="size-4" />
                            Añadir {config.assetLabel.toLowerCase()}
                          </Button>
                        }
                      />
                    </div>
                    {vehicles === undefined ? (
                      <div className="space-y-2">
                        <Skeleton className="h-14 w-full" />
                        <Skeleton className="h-14 w-full" />
                      </div>
                    ) : vehicles.length === 0 ? (
                      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-sm text-muted-foreground">
                        Aún no tiene {config.assetLabelPlural.toLowerCase()} registrados.
                      </p>
                    ) : (
                      <ul className="divide-y divide-border/60">
                        {vehicles.map((v) => (
                          <li key={v._id} className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onOpenChange(false);
                                router.push(`/vehiculos?vehicleId=${v._id}`);
                              }}
                              className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
                            >
                              <config.AssetIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium">{v.make} {v.model}{v.version ? ` ${v.version}` : ""}{v.year ? ` · ${v.year}` : ""}</span>
                                <span className="block truncate text-xs text-muted-foreground">
                                  {[v.color, v.mileage !== undefined ? `${v.mileage.toLocaleString()} km` : null, v.vin ? `VIN ${v.vin}` : null].filter(Boolean).join(" · ") || "Sin más datos"}
                                </span>
                              </span>
                              <span className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs uppercase tracking-wider">{v.plate || "Sin placa"}</span>
                            </button>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              className="shrink-0"
                              onClick={() => setNewOrder({ open: true, prefill: { clientId: client._id, clientName: client.name, vehicleId: v._id, mileage: v.mileage } })}
                            >
                              Nueva orden
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </DrawerPanel>
                </TabsPanel>
              )}

              {isProveedor && (
                <TabsPanel value="compras" className="flex min-h-0 flex-col">
                  <DrawerPanel className="overflow-y-auto !pt-3">
                    {purchases === undefined ? (
                      <Skeleton className="h-12 w-full" />
                    ) : purchases.recent.length === 0 ? (
                      <p className="rounded-lg border border-dashed px-3 py-8 text-center text-sm text-muted-foreground">Aún no tiene compras.</p>
                    ) : (
                      <>
                        <p className="pb-2 text-sm text-muted-foreground">
                          Comprado <span className="font-semibold tabular-nums text-foreground">{money.format(purchases.total)}</span>
                          {" · "}Por pagar <span className={cn("font-semibold tabular-nums", purchases.balance > 0 ? "text-warning-foreground" : "text-foreground")}>{money.format(purchases.balance)}</span>
                        </p>
                        <ul className="divide-y divide-border/60">
                          {purchases.recent.map((purchase) => (
                            <li key={purchase._id}>
                              <button
                                type="button"
                                onClick={() => {
                                  onOpenChange(false);
                                  router.push(`/compras/${purchase._id}`);
                                }}
                                className="flex w-full items-center gap-3 px-1 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40"
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-semibold">{purchase.number || "Sin número"}</span>
                                  <span className="block text-xs text-muted-foreground">{format(purchase.issueDate, "d MMM yyyy", { locale: es })} · {purchase.status === "Cancelada" ? "Anulada" : purchase.status}</span>
                                </span>
                                <span className="text-right text-sm tabular-nums">
                                  <span className="font-medium">{money.format(purchase.total)}</span>
                                  {purchase.status === "Recibida" && purchase.balance > 0 && <span className="block text-xs text-warning-foreground">Debe {money.format(purchase.balance)}</span>}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </DrawerPanel>
                </TabsPanel>
              )}

              <TabsPanel value="datos" className="flex min-h-0 flex-col">
                <DrawerPanel className="space-y-5 overflow-y-auto !pt-2">
                  {details.some((row) => row.value) && (
                    <dl className="space-y-3 text-sm">
                      {details.filter((row) => row.value).map((row) => (
                        <div key={row.label} className="flex justify-between gap-4">
                          <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
                          <dd className={cn("text-right", row.mono && "font-mono")}>{row.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {(client.notes || client.employmentNotes) && (
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-muted-foreground">Notas</p>
                      <p className="whitespace-pre-wrap text-sm">{[client.notes, client.employmentNotes].filter(Boolean).join("\n\n")}</p>
                    </div>
                  )}
                  {missing.length > 0 && (
                    <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
                      <span className="text-muted-foreground">Faltan datos: {missing.join(", ")}.</span>
                      <ClienteForm
                        client={client}
                        onOpenChange={setChildOpen}
                        trigger={<Button type="button" variant="ghost" size="xs">Completar</Button>}
                      />
                    </div>
                  )}
                </DrawerPanel>
              </TabsPanel>
            </Tabs>

            <DrawerFooter className="shrink-0 border-t py-3">
              <ClienteForm
                client={client}
                onOpenChange={setChildOpen}
                trigger={
                  <Button variant="outline" className="gap-2">
                    <PencilEdit01Icon className="size-4" />
                    Editar perfil
                  </Button>
                }
              />
            </DrawerFooter>
          </>
        )}
        <OrdenForm trigger={null} open={newOrder.open} prefill={newOrder.prefill} onOpenChange={(next) => setNewOrder((current) => ({ ...current, open: next }))} />
      </DrawerPopup>
    </Drawer>
  );
}
