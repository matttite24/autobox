"use client";

import { useStableQuery, useHeavyQuery } from "@/hooks/use-stable-query";
import { useDebounce } from "@/hooks/use-debounce";
import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toastManager } from "@/components/ui/toast";
import { ClienteForm } from "@/components/clientes/cliente-form";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { parseSriXml, codesInText, type SriInvoice } from "@/lib/sri-xml";
import { Alert01Icon, ArrowLeft01Icon, CheckmarkCircle01Icon, File01Icon, UserAdd01Icon } from "hugeicons-react";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";
import { purchaseTotals, vatFromRate } from "@convex/lib/purchaseTax";

type Parsed = { fileName: string; invoice: SriInvoice };

/**
 * Importa una factura electrónica del SRI (XML) como compra en borrador. El archivo se lee en el navegador:
 * no se sube, solo se guardan los datos extraídos al confirmar. El inventario no cambia hasta cargar la compra.
 */
export default function PurchaseXmlImportPage() {
  const { orgId } = useOrg();
  const router = useRouter();
  const createPurchase = useMutation(api.purchases.create);
  const suppliers = useQuery(api.clients.get, orgId ? { orgId, type: "Proveedor" } : "skip");
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const fileInput = useRef<HTMLInputElement>(null);

  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [saving, setSaving] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  // Producto elegido a mano por línea: un id lo enlaza, null la deja manual; sin entrada manda el emparejado automático
  const [picks, setPicks] = useState<Record<number, Id<"inventory"> | null>>({});

  const reset = () => {
    setParsed(null);
    setError(null);
    setSaving(false);
    setSupplierOpen(false);
    setPicks({});
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    reset();
    const result = parseSriXml(await file.text());
    if (result.ok) setParsed({ fileName: file.name.slice(0, 120), invoice: result.invoice });
    else setError(result.error);
  };

  // Del catálogo solo bajan los productos con los códigos de la factura y los elegidos a mano
  const codes = useMemo(
    () => (parsed?.invoice.lines ?? []).flatMap((line) => [...(line.code ? [line.code.toUpperCase()] : []), ...codesInText(line.description)]),
    [parsed],
  );
  const pickedIds = useMemo(() => Object.values(picks).filter((id): id is Id<"inventory"> => Boolean(id)), [picks]);
  const byCode = useStableQuery(api.inventory.byCodes, orgId && parsed ? { orgId, codes } : "skip");
  const chosen = useStableQuery(api.inventory.byIds, orgId && pickedIds.length ? { orgId, ids: pickedIds } : "skip");

  const taxRate = settings?.taxRate ?? 15;
  const zeroTaxRate = settings?.zeroTaxRate ?? 0;

  // Proveedor por RUC y producto por código (SKU o código interno). Un código repetido es ambiguo y no se adivina.
  const review = useMemo(() => {
    if (!parsed || !suppliers || !byCode || !settings) return null;
    const { invoice } = parsed;
    const supplier = invoice.supplier.ruc ? suppliers.find((s) => s.documentId?.trim() === invoice.supplier.ruc) : undefined;

    const byKey = new Map<string, typeof byCode>();
    for (const product of byCode) {
      for (const key of new Set([product.sku, product.code].filter(Boolean).map((k) => k!.trim().toUpperCase()))) {
        byKey.set(key, [...(byKey.get(key) ?? []), product]);
      }
    }
    const unique = (key: string) => (byKey.get(key)?.length === 1 ? byKey.get(key)![0] : undefined);

    const byId = new Map([...byCode, ...(chosen ?? [])].map((p) => [p._id, p]));
    const lines = invoice.lines.map((line, i) => {
      const keys = [...(line.code ? [line.code.toUpperCase()] : []), ...codesInText(line.description)];
      const auto = keys.map(unique).find(Boolean);
      const manual = i in picks;
      const product = manual ? (picks[i] ? byId.get(picks[i]!) : undefined) : auto;
      const unitCost = money.round(money.fromCents(line.unitCents));
      return { line, product, auto: !manual && Boolean(auto), unitCost, total: money.mul(unitCost, line.quantity), ...vatFromRate(line.vat, taxRate, zeroTaxRate) };
    });
    const totals = purchaseTotals(lines, taxRate, zeroTaxRate);
    const expected = money.fromCents(invoice.subtotalCents);
    const expectedTotal = money.fromCents(invoice.totalCents);
    return {
      supplier, lines, totals, expected, expectedTotal,
      unknownVat: [...new Set(lines.filter((l) => !l.known).map((l) => l.line.vat))],
      unmatched: lines.filter((l) => !l.product).length,
      balanced: money.eq(totals.subtotal, expected) && money.eq(totals.total, expectedTotal),
    };
  }, [parsed, suppliers, byCode, chosen, settings, taxRate, zeroTaxRate, picks]);

  const handleImport = async () => {
    if (!orgId || !parsed || !review?.supplier) return;
    const { invoice, fileName } = parsed;
    setSaving(true);
    try {
      const id: Id<"purchases"> = await createPurchase({
        orgId,
        number: invoice.number,
        documentType: "Factura",
        supplierId: review.supplier._id,
        supplierName: review.supplier.name,
        issueDate: new Date(`${invoice.date}T00:00:00`).getTime(),
        xmlInfo: {
          fileName,
          accessKey: invoice.accessKey,
          authorization: invoice.authorization,
          authorizedAt: invoice.authorizedAt,
          buyerRuc: invoice.buyer.ruc,
          buyerName: invoice.buyer.name,
          subtotal: review.expected,
          total: review.expectedTotal,
        },
        items: review.lines.map(({ line, product, unitCost, total, vat }) => ({
          id: crypto.randomUUID(),
          inventoryId: product?._id,
          description: line.description || line.code || "Sin descripción",
          quantity: line.quantity,
          unitCost,
          total,
          vat,
        })),
      });
      toastManager.add({ type: "success", title: "Factura importada en borrador", description: "Revisa las líneas y carga la compra al inventario." });
      router.push(`/compras/${id}`);
    } catch (e) {
      toastManager.add({ type: "error", title: "No se pudo importar", description: errorMessage(e, "Inténtalo de nuevo.") });
      setSaving(false);
    }
  };

  const back = (
    <Button variant="ghost" size="sm" render={<Link href="/compras" />}>
      <ArrowLeft01Icon className="size-4" />
      Compras
    </Button>
  );
  const loading = Boolean(parsed) && !review;

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader
        title="Importar factura XML"
        mobileTitle="Importar XML"
        actions={
          <div className="flex items-center gap-2">
            {back}
            {parsed && <Button variant="outline" size="sm" onClick={reset} disabled={saving}>Elegir otro archivo</Button>}
            <Button size="sm" onClick={handleImport} disabled={saving || !review?.supplier}>{saving ? "Importando..." : "Importar como borrador"}</Button>
          </div>
        }
      />
      <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <input ref={fileInput} type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />

        {!parsed && (
          <div className="mx-auto max-w-2xl space-y-4">
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); void readFile(e.dataTransfer.files[0]); }}
              className={cn("flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-16 text-center transition-colors hover:bg-muted/40", dragging && "border-primary bg-primary/5")}
            >
              <File01Icon className="size-8 text-muted-foreground" />
              <span className="text-sm font-medium">Arrastra el XML autorizado del SRI o haz clic para elegirlo</span>
              <span className="text-xs text-muted-foreground">Máximo 2 MB. El archivo no se sube: se lee en tu navegador. Se crea una compra en borrador y el inventario no cambia hasta que la cargues.</span>
            </button>
            {error && (
              <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                <Alert01Icon className="mt-0.5 size-4 shrink-0" />
                {error}
              </p>
            )}
          </div>
        )}

        {loading && <p className="text-sm text-muted-foreground">Comparando con tus proveedores y productos…</p>}

        {parsed && review && (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
            <section className="min-w-0">
              <h2 className="mb-4 text-base font-semibold">Líneas de la factura ({review.lines.length})</h2>
              <div className="overflow-x-auto rounded-xl border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Descripción</TableHead>
                      <TableHead className="text-right">Cant.</TableHead>
                      <TableHead className="text-right">Costo</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                      <TableHead className="text-right">IVA</TableHead>
                      <TableHead>Producto</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {review.lines.map(({ line, product, auto, unitCost, total }, i) => (
                      <TableRow key={i}>
                        <TableCell className="max-w-xs">
                          <span className="block whitespace-normal">{line.description}</span>
                          {line.code && <span className="text-xs text-muted-foreground">{line.code}</span>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{line.quantity}</TableCell>
                        <TableCell className="text-right tabular-nums">{money.format(unitCost)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money.format(total)}</TableCell>
                        <TableCell className="text-right tabular-nums text-muted-foreground">{line.vat}%</TableCell>
                        <TableCell>
                          <ProductPicker orgId={orgId!} product={product} auto={auto} onPick={(id) => setPicks((prev) => ({ ...prev, [i]: id }))} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {review.unmatched > 0 && (
                <p className="mt-3 text-xs text-muted-foreground">
                  {review.unmatched} {review.unmatched === 1 ? "línea sin producto" : "líneas sin producto"}: elígelo en la columna «Producto». Las que queden sin producto se importan como líneas manuales y no entran al inventario.
                </p>
              )}
            </section>

            <aside className="min-w-0 space-y-4">
              <section className="grid gap-1 rounded-xl border bg-card p-5 text-sm">
                <h2 className="mb-1 text-base font-semibold">Factura {parsed.invoice.number}</h2>
                <p className="text-muted-foreground">Emisión {parsed.invoice.date.split("-").reverse().join("/")}</p>
                {parsed.invoice.buyer.name && <p className="text-xs text-muted-foreground">Comprador: {parsed.invoice.buyer.name} ({parsed.invoice.buyer.ruc})</p>}
                {!parsed.invoice.authorization && <p className="text-xs text-amber-600">Este XML no trae número de autorización.</p>}
                <p className="mt-1 truncate text-xs text-muted-foreground" title={parsed.fileName}>{parsed.fileName}</p>
              </section>

              <section className="rounded-xl border bg-card p-5 text-sm">
                <h2 className="mb-2 text-base font-semibold">Proveedor</h2>
                <p className="font-medium">{parsed.invoice.supplier.name}</p>
                <p className="text-xs text-muted-foreground">RUC {parsed.invoice.supplier.ruc}</p>
                {review.supplier ? (
                  <p className="mt-3 flex items-center gap-2 text-emerald-700"><CheckmarkCircle01Icon className="size-4" /> Ya registrado: {review.supplier.name}</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    <p className="flex items-start gap-2 text-destructive"><Alert01Icon className="mt-0.5 size-4 shrink-0" /> No tienes un proveedor con este RUC.</p>
                    <Button size="sm" variant="outline" className="w-full" onClick={() => setSupplierOpen(true)}>
                      <UserAdd01Icon className="size-4" />
                      Crear proveedor con los datos de la factura
                    </Button>
                  </div>
                )}
              </section>

              <section className="grid gap-2 rounded-xl border bg-card p-5 text-sm">
                <h2 className="text-base font-semibold">Cuadre con el XML</h2>
                <p className={cn("flex items-start gap-2", review.balanced ? "text-emerald-700" : "text-destructive")}>
                  {review.balanced ? <CheckmarkCircle01Icon className="mt-0.5 size-4 shrink-0" /> : <Alert01Icon className="mt-0.5 size-4 shrink-0" />}
                  {review.balanced
                    ? "Subtotal y total coinciden con el XML."
                    : "No coincide: se debe a que Autobox recalcula costo × cantidad con costos de 2 decimales. Revísalo en el borrador."}
                </p>
                <dl className="divide-y divide-border">
                  <TotalRow label="Subtotal" xml={review.expected} saved={review.totals.subtotal} />
                  <TotalRow label={`Base IVA ${taxRate}%`} saved={review.totals.taxableBase} />
                  <TotalRow label={`Base IVA ${zeroTaxRate}%`} saved={review.totals.zeroBase} />
                  <TotalRow label="IVA" saved={review.totals.tax} />
                  <TotalRow label="Total" xml={review.expectedTotal} saved={review.totals.total} strong />
                </dl>
                <p className="text-xs text-muted-foreground">Las tasas de IVA se cambian en Ajustes.</p>
                {review.unknownVat.length > 0 && (
                  <p className="flex items-start gap-2 text-amber-700">
                    <Alert01Icon className="mt-0.5 size-4 shrink-0" />
                    Hay líneas con IVA {review.unknownVat.join("%, ")}%, que no coincide con las tasas de Ajustes ({taxRate}% y {zeroTaxRate}%). Se asignaron a la más cercana; si la tasa cambió, actualízala en Ajustes y vuelve a importar.
                  </p>
                )}
              </section>
            </aside>
          </div>
        )}
      </main>

      {parsed && supplierOpen && (
        <ClienteForm
          key={parsed.invoice.accessKey || parsed.fileName}
          fixedType="Proveedor"
          defaults={{
            name: parsed.invoice.supplier.name,
            documentId: parsed.invoice.supplier.ruc,
            company: parsed.invoice.supplier.tradeName,
            address: parsed.invoice.supplier.address,
          }}
          open
          onOpenChange={(next) => { if (!next) setSupplierOpen(false); }}
        />
      )}
    </div>
  );
}

function TotalRow({ label, xml, saved, strong }: { label: string; xml?: number; saved: number; strong?: boolean }) {
  const differs = xml !== undefined && !money.eq(xml, saved);
  return (
    <div className={cn("flex items-baseline justify-between gap-3 py-1.5", strong && "font-semibold")}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">
        {differs && <span className="mr-2 text-xs text-muted-foreground line-through">XML {money.format(xml)}</span>}
        <span className={cn(differs && "text-destructive")}>{money.format(saved)}</span>
      </dd>
    </div>
  );
}

/** Producto del inventario de una línea: muestra el emparejado (automático o elegido) y permite buscar otro o dejarla manual. */
function ProductPicker({ orgId, product, auto, onPick }: { orgId: Id<"organizations">; product?: Pick<Doc<"inventory">, "_id" | "name">; auto: boolean; onPick: (id: Id<"inventory"> | null) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const term = useDebounce(search.trim());
  const recent = useQuery(api.inventory.list, open && !term ? { orgId, limit: 8 } : "skip");
  const found = useHeavyQuery(api.inventory.searchForOrder, open && term ? { orgId, term, limit: 8 } : "skip");
  const matches = (term ? found : recent)?.items ?? [];
  const choose = (id: Id<"inventory"> | null) => { onPick(id); setOpen(false); setSearch(""); };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button type="button" variant="outline" size="sm" className={cn("h-auto min-h-8 w-full max-w-56 justify-start whitespace-normal py-1 text-left font-normal", !product && "text-muted-foreground")}>
            {product ? <span className="min-w-0"><span className="block truncate">{product.name}</span>{auto && <span className="block text-xs text-muted-foreground">Por código</span>}</span> : "Elegir producto…"}
          </Button>
        }
      />
      <PopoverContent className="w-80 p-2" align="end">
        <Input autoFocus placeholder="Buscar por nombre, SKU o código" aria-label="Buscar producto" value={search} onChange={(e) => setSearch(e.target.value)} />
        <ul className="mt-2 max-h-64 overflow-y-auto" role="listbox">
          {matches.map((item) => (
            <li key={item._id}>
              <button type="button" role="option" aria-selected={item._id === product?._id} onClick={() => choose(item._id)} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent">
                <span className="min-w-0 truncate">{item.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{item.sku || item.code}</span>
              </button>
            </li>
          ))}
          {matches.length === 0 && <li className="px-2 py-3 text-center text-sm text-muted-foreground">Sin resultados</li>}
        </ul>
        {product && (
          <Button type="button" variant="ghost" size="sm" className="mt-1 w-full" onClick={() => choose(null)}>Dejar como línea manual</Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
