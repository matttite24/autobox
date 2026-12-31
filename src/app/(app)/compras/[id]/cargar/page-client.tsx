"use client";

import { PURCHASE_REVIEW_TOUR } from "@/lib/tours";
import { docTaxRate, docZeroTaxRate } from "@convex/lib/taxes";
import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { useHeavyQuery, useStableQuery } from "@/hooks/use-stable-query";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchSelect } from "@/components/ui/search-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { PurchasePaymentDialog } from "@/components/compras/purchase-payment-dialog";
import { emptyPaymentDraft, type PaymentDraft } from "@/components/compras/payment-method-fields";
import { CodeInput, ProductCode } from "@/components/compras/code-input";
import { PurchaseHeader } from "@/components/compras/purchase-header";
import { PurchaseSteps } from "@/components/compras/purchase-steps";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "@/components/ui/dialog";
import { allocateInstallments, nextInstallment, planIssue } from "@convex/lib/installments";
import { isExpenseLine, isServiceLine, purchaseTotals } from "@convex/lib/purchaseTax";
import { normalizeSearch } from "@convex/lib/searchText";
import * as money from "@convex/lib/money";

type Purchase = Doc<"purchases">;
type Line = Purchase["items"][number];
type Plan = Record<string, NonNullable<Line["load"]>>;

/** Valor del desplegable para la categoría que el servidor crea si hace falta. */
const DEFAULT_CATEGORY = "importados";

const back = (id: string) => ({ href: `/compras/${id}`, label: "Volver a la compra" });

export default function PurchaseLoadClientPage() {
  const { id } = useParams<{ id: string }>();
  const purchase = useQuery(api.purchases.getById, { id });

  if (!purchase) {
    return (
      <div className="flex h-full flex-col">
        <AppHeader title="Cargar al inventario" back={back(id)} stacked />
        <main className="p-6">
          {purchase === null ? <p className="text-sm text-muted-foreground">Esta compra no existe o fue eliminada.</p> : <Skeleton className="h-64 w-full" />}
        </main>
      </div>
    );
  }
  return <LoadForm key={purchase._id} purchase={purchase} />;
}

/** Revisión previa a la carga. Lo que se completa aquí queda guardado en la compra para seguir después. */
function LoadForm({ purchase }: { purchase: Purchase & { supplierData?: Doc<"clients"> | null } }) {
  const router = useRouter();
  const closePurchase = useMutation(api.purchases.closePurchase);
  const saveLoadPlan = useMutation(api.purchases.saveLoadPlan);
  const items = purchase.items;
  const ids = items.flatMap((line) => (line.inventoryId ? [line.inventoryId] : []));
  const products = useStableQuery(api.inventory.byIds, ids.length ? { orgId: purchase.orgId, ids } : "skip");
  const categories = useQuery(api.categories.list, { orgId: purchase.orgId });
  const matches = useHeavyQuery(api.purchases.loadMatches, purchase.status === "Borrador" ? { id: purchase._id } : "skip");
  const settings = useQuery(api.organizations.settings, { orgId: purchase.orgId });
  const services = useQuery(api.services.get, { orgId: purchase.orgId });

  const [plan, setPlan] = useState<Plan>(() => Object.fromEntries(items.map((line) => [line.id, line.load ?? {}])));
  const [margin, setMargin] = useState(() => String(purchase.loadPlan?.margin ?? 30));
  const [loading, setLoading] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [codes, setCodes] = useState<Record<string, string>>(() => Object.fromEntries(items.map((line) => [line.id, line.code ?? ""])));
  const [now] = useState(() => Date.now());
  const [pay, setPay] = useState<{ draft: PaymentDraft; title: string; open: boolean } | null>(null);

  const isDraft = purchase.status === "Borrador";
  const { total } = purchaseTotals(items, docTaxRate(purchase, settings), docZeroTaxRate(purchase, settings));
  const paid = money.sum((purchase.payments ?? []).map((payment) => payment.amount));
  const balance = money.sub(total, paid);
  const problem = purchase.paymentTerms === "Credito" ? planIssue(purchase.installments, total) : undefined;

  const skippedOf = (line: Line) => !line.inventoryId && (plan[line.id]?.skip ?? isExpenseLine(line.description));
  const nameOf = (line: Line) => plan[line.id]?.name ?? line.description;
  const isService = (line: Line) => skippedOf(line) && (plan[line.id]?.service ?? isServiceLine(line.description));
  const serviceByName = new Map((services ?? []).map((service) => [normalizeSearch(service.name), service]));
  const serviceOf = (line: Line) => (isService(line) ? serviceByName.get(normalizeSearch(nameOf(line))) : undefined);
  // Un servicio que ya existe conserva su precio mientras no se escriba otro
  const priceOf = (line: Line) => plan[line.id]?.salePrice ?? serviceOf(line)?.salePrice ?? money.round(line.unitCost * (1 + (Number(margin) || 0) / 100));
  const creating = items.filter((line) => !line.inventoryId && !skippedOf(line));
  const asServices = items.filter(isService);
  const incomplete = [...creating, ...asServices].some((line) => !nameOf(line).trim() || !(priceOf(line) >= 0));
  const loadable = items.filter((line) => line.inventoryId || !skippedOf(line));

  const categoryOptions = [
    { value: DEFAULT_CATEGORY, label: "Importados" },
    ...(categories ?? []).filter((c) => c.name !== "Importados").map((c) => ({ value: c._id as string, label: c.name })).sort((a, b) => a.label.localeCompare(b.label, "es")),
  ];

  const fail = (title: string, error: unknown) => toastManager.add({ type: "error", title, description: errorMessage(error, "Inténtalo de nuevo.") });

  const save = (next: { plan?: Plan; margin?: string; codes?: Record<string, string> }) => {
    if (!isDraft) return;
    const current = next.plan ?? plan;
    saveLoadPlan({
      id: purchase._id,
      lines: items.map((line) => ({ lineId: line.id, ...current[line.id], code: (next.codes ?? codes)[line.id] ?? "" })),
      margin: Number(next.margin ?? margin) || 0,
    }).catch((error) => fail("No se pudo guardar el avance", error));
  };

  const change = (lineId: string, changes: Plan[string]) => {
    const next = { ...plan, [lineId]: { ...plan[lineId], ...changes } };
    setPlan(next);
    return next;
  };

  const load = async (thenPay: boolean) => {
    setLoading(true);
    try {
      await closePurchase({
        id: purchase._id,
        newProducts: creating.map((line) => ({
          lineId: line.id,
          name: nameOf(line).trim(),
          salePrice: priceOf(line),
          categoryId: plan[line.id]?.categoryId,
        })),
        newServices: asServices.map((line) => ({ lineId: line.id, name: nameOf(line).trim(), salePrice: priceOf(line) })),
      });
      toastManager.add({ type: "success", title: "Compra cargada", description: asServices.length ? "Los servicios ya se pueden agregar a una orden." : "El inventario se actualizó con los ítems." });
      setCompleting(false);
      if (!thenPay || balance <= 0) return router.replace(`/compras/${purchase._id}`);
      const next = purchase.paymentTerms === "Credito" && purchase.installments ? nextInstallment(allocateInstallments(purchase.installments, paid, now)) : undefined;
      setPay({
        draft: { ...emptyPaymentDraft(next ? next.balance : balance), method: next?.method ?? "Efectivo" },
        title: next ? `Pagar cuota ${next.index}` : "Registrar pago",
        open: true,
      });
    } catch (error) {
      fail("No se pudo cargar la compra", error);
    } finally {
      setLoading(false);
    }
  };

  const added = new Map<string, number>();
  const byId = new Map((products ?? []).map((p) => [p._id, p]));
  const missing = products ? items.filter((line) => line.inventoryId && !byId.has(line.inventoryId)) : [];
  // Productos existentes cuyo costo cambia al cargar esta compra
  const costChanges = items.filter((line) => {
    const known = line.inventoryId ? byId.get(line.inventoryId) : skippedOf(line) ? undefined : matches?.[line.id];
    return Boolean(known?.costPrice) && !money.eq(known!.costPrice!, line.unitCost);
  }).length;
  const cannotLoad = loading || !isDraft || items.length === 0 || Boolean(problem) || incomplete || missing.length > 0;

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <PurchaseHeader
        tour={isDraft ? PURCHASE_REVIEW_TOUR : undefined}
        purchase={purchase}
        taxRate={docTaxRate(purchase, settings)}
        zeroTaxRate={docZeroTaxRate(purchase, settings)}
        actions={
          isDraft && <PurchaseSteps purchaseId={purchase._id} current={2} disabled={cannotLoad} onComplete={() => setCompleting(true)} />
        }
      />

      <main className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        {problem && <p className="rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm font-medium text-destructive-foreground">Plan de crédito incompleto: {problem}</p>}
        {isDraft && missing.length > 0 && (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2 text-sm font-medium text-destructive-foreground">
            El producto de «{missing.map((line) => line.description).join("», «")}» ya no existe. Cámbialo o quítalo en la compra.
          </p>
        )}
        {!isDraft && !pay && <p className="text-sm text-muted-foreground">Esta compra ya no está en borrador.</p>}

        {isDraft && costChanges > 0 && (
          <p className="rounded-lg border border-warning/40 bg-warning/8 px-3 py-2 text-sm font-medium text-warning-foreground">
            {costChanges === 1 ? "1 producto cambia de costo" : `${costChanges} productos cambian de costo`} con esta compra. Revisa sus precios de venta.
          </p>
        )}

        {isDraft && (
          <>
            <div className="flex flex-wrap items-end gap-4">
              {items.some((line) => !line.inventoryId) && (
                <>
                  <div data-tour="carga-margen" className="w-28 space-y-1">
                    <Label htmlFor="margin">Ganancia %</Label>
                    <Input
                      id="margin"
                      type="number"
                      min="0"
                      step="any"
                      value={margin}
                      onChange={(e) => {
                        setMargin(e.target.value);
                        // Cambiar el margen recalcula los precios propuestos
                        setPlan((current) => Object.fromEntries(Object.entries(current).map(([key, value]) => [key, { ...value, salePrice: undefined }])));
                      }}
                      onBlur={() => save({})}
                    />
                  </div>
                </>
              )}
              <p className="ml-auto text-sm text-muted-foreground">
                {loadable.length} de {items.length} {items.length === 1 ? "línea entra" : "líneas entran"} al inventario{asServices.length > 0 && ` · ${asServices.length} a Servicios`} · Total <span className="font-semibold text-foreground tabular-nums">{money.format(total)}</span>
              </p>
            </div>

            {/* Con ancho es una tabla; sin él (teléfono), cada producto se apila en su propia ficha */}
            <div data-tour="carga-tabla" className="@container rounded-xl border bg-card">
              <Table className="@max-4xl:block">
                <TableHeader className="@max-4xl:hidden">
                  <TableRow>
                    <TableHead className="w-14">Entra</TableHead>
                    <TableHead className="w-40 @6xl:w-60">Código</TableHead>
                    <TableHead>Producto</TableHead>
                    <TableHead className="w-36 @6xl:w-56">Categoría</TableHead>
                    <TableHead className="w-16 text-right">Cant.</TableHead>
                    <TableHead className="w-24 text-right @6xl:w-32">Costo</TableHead>
                    <TableHead className="w-20 text-right @6xl:w-28">Stock</TableHead>
                    <TableHead className="w-28 text-right @6xl:w-32">Venta sin IVA</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="@max-4xl:block">
                  {items.map((line) => {
                    const product = line.inventoryId ? byId.get(line.inventoryId) : undefined;
                    const skipped = skippedOf(line);
                    // Dos líneas del mismo producto se suman: el stock "antes" de la segunda ya incluye la primera
                    // Línea «nueva» que en realidad se suma a un producto que ya existe
                    const match = !line.inventoryId && !skipped ? matches?.[line.id] : undefined;
                    const before = product ? product.quantity + (added.get(product._id) ?? 0) : (match?.quantity ?? 0);
                    if (product) added.set(product._id, (added.get(product._id) ?? 0) + line.quantity);
                    const previous = (product ?? match)?.costPrice ?? 0;
                    const pct = previous > 0 ? (line.unitCost - previous) / previous : 0;
                    const changesCost = previous > 0 && !money.eq(previous, line.unitCost);
                    return (
                      <TableRow key={line.id} className="@max-4xl:grid @max-4xl:grid-cols-2 @max-4xl:p-2">
                        <TableCell className="align-top @max-4xl:col-span-2 @max-4xl:flex @max-4xl:items-center @max-4xl:gap-2">
                          <Checkbox
                            className="@4xl:mt-1.5"
                            aria-label={`${line.description} entra al inventario`}
                            disabled={Boolean(line.inventoryId)}
                            checked={!skipped}
                            onCheckedChange={(checked) => save({ plan: change(line.id, { skip: checked !== true }) })}
                          />
                          <span aria-hidden className="text-sm @4xl:hidden">Entra al inventario</span>
                        </TableCell>
                        <TableCell className="whitespace-normal break-all align-top @max-4xl:col-span-2">
                          {!line.inventoryId && !skipped ? (
                            <CodeInput
                              label={`Código de ${nameOf(line)}`}
                              value={codes[line.id] ?? ""}
                              onChange={(value) => setCodes((current) => ({ ...current, [line.id]: value }))}
                              onCommit={(value) => save({ codes: { ...codes, [line.id]: value } })}
                            />
                          ) : product ? (
                            <ProductCode product={product} label={`Código de ${product.name}`} />
                          ) : (
                            <span className="inline-block py-1.5 font-mono text-xs">{codes[line.id] || "—"}</span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-normal break-words align-top @max-4xl:col-span-2">
                          {(!line.inventoryId && !skipped) || isService(line) ? (
                            <Input size="sm" aria-label={skipped ? "Nombre del servicio" : "Nombre del producto nuevo"} value={nameOf(line)} onChange={(e) => change(line.id, { name: e.target.value })} onBlur={() => save({})} />
                          ) : (
                            <span className="inline-block py-1.5 font-medium">{product?.name ?? line.description}</span>
                          )}
                          {!line.inventoryId && !match && <span className="mt-1 block text-xs text-muted-foreground">{skipped ? "Gasto: no entra al inventario" : "Producto nuevo"}</span>}
                          {skipped && (
                            <label className="mt-1.5 flex w-fit cursor-pointer items-center gap-2 text-xs font-medium">
                              <Checkbox checked={isService(line)} onCheckedChange={(checked) => save({ plan: change(line.id, { service: checked === true, salePrice: undefined }) })} />
                              Guardar como servicio
                            </label>
                          )}
                          {serviceOf(line) && <span className="mt-1 block text-xs font-medium text-warning-foreground">Ya existe en Servicios: se actualizan su costo y precio.</span>}
                          {isService(line) && line.unitCost > priceOf(line) && <span className="mt-1 block text-xs font-medium text-destructive-foreground">El precio de venta queda por debajo del costo.</span>}
                          {match && <span className="mt-1 block text-xs font-medium text-warning-foreground">Se sumará a «{match.name}» ({match.code}), que ya existe.</span>}
                          {line.unitCost === 0 && <span className="mt-1 block text-xs font-medium text-warning-foreground">El costo es $0.</span>}
                          {changesCost && (
                            <span className="mt-1 block text-xs font-medium text-warning-foreground">
                              El costo {pct > 0 ? "subió" : "bajó"} {Math.round(Math.abs(pct) * 100)}%: al cargar reemplaza al anterior y el precio de venta no cambia.
                            </span>
                          )}
                          {(product ?? match) && line.unitCost > (product ?? match)!.salePrice && (
                            <span className="mt-1 block text-xs font-medium text-destructive-foreground">El precio de venta queda por debajo del costo.</span>
                          )}
                          {product?.status === "Inactivo" && <span className="mt-1 block text-xs font-medium text-warning-foreground">El producto está inactivo.</span>}
                        </TableCell>
                        <TableCell className="whitespace-normal break-words align-top @max-4xl:col-span-2">
                          <span className="block text-left text-xs font-normal text-muted-foreground @4xl:hidden">Categoría</span>
                          {!line.inventoryId && !skipped && !match ? (
                            <SearchSelect
                              label={`Categoría de ${nameOf(line)}`}
                              value={plan[line.id]?.categoryId ?? DEFAULT_CATEGORY}
                              options={categoryOptions}
                              onChange={(value) => save({ plan: change(line.id, { categoryId: value === DEFAULT_CATEGORY ? undefined : (value as Id<"categories">) }) })}
                            />
                          ) : (
                            // Un producto que ya existe conserva su categoría
                            <span className="inline-block py-1.5 text-muted-foreground">{categories?.find((c) => c._id === (product ?? match)?.categoryId)?.name ?? "—"}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right align-top tabular-nums @max-4xl:text-left"><span className="block text-left text-xs font-normal text-muted-foreground @4xl:hidden">Cantidad</span><span className="inline-block py-1.5">{line.quantity}</span></TableCell>
                        <TableCell className="text-right align-top tabular-nums @max-4xl:text-left">
                          <span className="block text-left text-xs font-normal text-muted-foreground @4xl:hidden">Costo</span>
                          <span className="inline-block py-1.5">{money.format(line.unitCost)}</span>
                          {previous > 0 && !money.eq(previous, line.unitCost) && <span className="block text-xs text-muted-foreground">antes {money.format(previous)}</span>}
                        </TableCell>
                        <TableCell className="text-right align-top tabular-nums @max-4xl:text-left">
                          <span className="block text-left text-xs font-normal text-muted-foreground @4xl:hidden">Stock</span>
                          <span className="inline-block py-1.5">{skipped ? "—" : `${before} → ${before + line.quantity}`}</span>
                        </TableCell>
                        <TableCell className="text-right align-top tabular-nums @max-4xl:text-left">
                          <span className="block text-left text-xs font-normal text-muted-foreground @4xl:hidden">Venta sin IVA</span>
                          {(!line.inventoryId && !skipped && !match) || isService(line) ? (
                            <Input size="sm" type="number" min="0" step="0.01" aria-label="Precio de venta sin IVA" className="text-right" value={priceOf(line)} onChange={(e) => change(line.id, { salePrice: e.target.value === "" ? undefined : Number(e.target.value) })} onBlur={() => save({})} />
                          ) : (
                            <span className="inline-block py-1.5 text-muted-foreground">{product || match ? money.format((product ?? match)!.salePrice) : "—"}</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <p className="text-xs text-muted-foreground">Los cambios se guardan automáticamente. El inventario se actualiza al cargar la compra.</p>
          </>
        )}
      </main>

      <Dialog open={completing} onOpenChange={(open) => !loading && setCompleting(open)}>
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>Completar la compra</DialogTitle>
            <DialogDescription>
              {loadable.length} {loadable.length === 1 ? "línea entra" : "líneas entran"} al inventario{asServices.length > 0 && ` · ${asServices.length} a Servicios`} · Total {money.format(total)}
              {paid > 0 && ` · Pagado ${money.format(paid)}`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel className="grid grid-cols-1 gap-3">
            {balance > 0 && (
              <Button variant="success" className="h-auto flex-col items-start gap-0.5 whitespace-normal py-3 text-left sm:h-auto" disabled={cannotLoad} onClick={() => load(true)}>
                <span className="font-semibold">{loading ? "Cargando..." : "Cargar y pagar"}</span>
                <span className="text-xs font-normal opacity-90">Entra al inventario y registras el pago ahora. Saldo {money.format(balance)}.</span>
              </Button>
            )}
            <Button variant="outline" className="h-auto flex-col items-start gap-0.5 whitespace-normal py-3 text-left sm:h-auto" disabled={cannotLoad} onClick={() => load(false)}>
              <span className="font-semibold">{balance > 0 ? "Solo cargar" : "Cargar"}</span>
              <span className="text-xs font-normal text-muted-foreground">
                {balance > 0 ? "Entra al inventario y queda pendiente de pago con el proveedor." : "Entra al inventario. La compra ya está pagada."}
              </span>
            </Button>
          </DialogPanel>
        </DialogPopup>
      </Dialog>

      {pay && (
        <PurchasePaymentDialog
          purchase={purchase}
          balance={balance}
          open={pay.open}
          onOpenChange={(open) => {
            setPay({ ...pay, open });
            if (!open) router.replace(`/compras/${purchase._id}`);
          }}
          initial={pay.draft}
          title={pay.title}
        />
      )}
    </div>
  );
}
