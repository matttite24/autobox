"use client";

import { XML_TOUR } from "@/lib/tours";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { usePeople } from "@/hooks/use-people";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { useStableQuery } from "@/hooks/use-stable-query";
import { useOrg } from "@/components/providers/org-provider";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import { ClienteForm } from "@/components/clientes/cliente-form";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { parseSriXml, codesInText, type SriInvoice } from "@/lib/sri-xml";
import { AlertCircleIcon, ChevronLeftIcon, FileIcon, UserPlusIcon } from "@/components/icons";
import { cn } from "@/lib/utils";
import * as money from "@convex/lib/money";
import { vatFromRate } from "@convex/lib/purchaseTax";

type Parsed = { fileName: string; invoice: SriInvoice };

/**
 * Carga una factura electrónica del SRI (XML): crea la compra en borrador y abre su pantalla. El archivo se lee
 * en el navegador y no se sube. Si el proveedor no existe, primero se crea con los datos de la factura.
 */
export default function PurchaseXmlImportPage() {
  const { orgId } = useOrg();
  const router = useRouter();
  const createPurchase = useMutation(api.purchases.create);
  const suppliers = usePeople(orgId, { role: "Proveedor" });
  const people = usePeople(orgId);
  const addSupplierRole = useMutation(api.clients.addSupplierRole);
  const settings = useQuery(api.organizations.settings, orgId ? { orgId } : "skip");
  const fileInput = useRef<HTMLInputElement>(null);
  const created = useRef<Parsed | null>(null);

  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);

  const reset = () => {
    setParsed(null);
    setError(null);
    setSupplierOpen(false);
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    reset();
    const result = parseSriXml(await file.text());
    if (!result.ok) return setError(result.error);
    setParsed({ fileName: file.name.slice(0, 120), invoice: result.invoice });
  };

  // Del catálogo solo bajan los productos con los códigos de la factura
  const codes = useMemo(
    () => (parsed?.invoice.lines ?? []).flatMap((line) => [...[line.code || line.auxCode].filter(Boolean).map((c) => c.toUpperCase()), ...codesInText(line.description)]),
    [parsed],
  );
  const byCode = useStableQuery(api.inventory.byCodes, orgId && parsed ? { orgId, codes } : "skip");

  const ruc = parsed?.invoice.supplier.ruc;
  const supplier = ruc ? suppliers?.find((s) => s.documentId?.trim() === ruc) : undefined;
  // Con ese RUC pero sin el rol: no se puede crear otra ficha, se le añade el rol
  const person = ruc && !supplier ? people?.find((p) => p.documentId?.trim() === ruc) : undefined;

  const [asked, setAsked] = useState<Parsed | null>(null);
  if (parsed && suppliers && people && !supplier && !person && asked !== parsed) {
    setAsked(parsed);
    setSupplierOpen(true);
  }

  // Con el proveedor y el catálogo listos, el borrador se crea solo (una vez por archivo)
  useEffect(() => {
    if (!orgId || !parsed || !supplier || !byCode || !settings || created.current === parsed) return;
    created.current = parsed;
    const { invoice, fileName } = parsed;

    // Producto por código (SKU o código interno). Un código repetido es ambiguo y no se adivina.
    const byKey = new Map<string, typeof byCode>();
    for (const product of byCode) {
      for (const key of new Set([product.sku, product.code].filter(Boolean).map((k) => k!.trim().toUpperCase()))) {
        byKey.set(key, [...(byKey.get(key) ?? []), product]);
      }
    }
    const unique = (key: string) => (byKey.get(key)?.length === 1 ? byKey.get(key)![0] : undefined);
    const unknownVat = new Set<number>();
    const items = invoice.lines.map((line) => {
      const code = line.code || line.auxCode;
      const keys = [...(code ? [code.toUpperCase()] : []), ...codesInText(line.description)];
      const unitCost = money.round(money.fromCents(line.unitCents));
      const { vat, known } = vatFromRate(line.vat, settings.taxRate ?? 15, settings.zeroTaxRate ?? 0);
      if (!known) unknownVat.add(line.vat);
      return {
        id: crypto.randomUUID(),
        inventoryId: keys.map(unique).find(Boolean)?._id,
        code: code || undefined,
        description: line.description || line.code || "Sin descripción",
        quantity: line.quantity,
        unitCost,
        total: money.fromCents(line.totalCents), // el de la factura, no costo × cantidad
        vat,
      };
    });

    createPurchase({
      orgId,
      number: invoice.number,
      documentType: "Factura",
      supplierId: supplier._id,
      supplierName: supplier.name,
      issueDate: new Date(`${invoice.date}T00:00:00`).getTime(),
      xmlInfo: {
        fileName,
        accessKey: invoice.accessKey,
        authorization: invoice.authorization,
        authorizedAt: invoice.authorizedAt,
        buyerRuc: invoice.buyer.ruc,
        buyerName: invoice.buyer.name,
        subtotal: money.fromCents(invoice.subtotalCents),
        total: money.fromCents(invoice.totalCents),
      },
      items,
    })
      .then((id: Id<"purchases">) => {
        toastManager.add({
          type: unknownVat.size ? "warning" : "success",
          title: "Borrador creado",
          description: unknownVat.size ? `Revisa el IVA: la factura trae ${[...unknownVat].join("%, ")}%, que no está en Ajustes.` : "Completa los productos de cada línea.",
        });
        setParsed(null); // al volver a esta pantalla queda lista para otro archivo
        router.replace(`/compras/${id}`);
      })
      .catch((e: unknown) => {
        setError(errorMessage(e, "No se pudo crear la compra."));
        setParsed(null);
      });
  }, [orgId, parsed, supplier, byCode, settings, createPurchase, router]);

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">
      <AppHeader tour={XML_TOUR}
        title="Cargar factura XML"
        mobileTitle="Cargar XML"
        actions={
          <Button variant="ghost" size="sm" render={<Link href="/compras" />}>
            <ChevronLeftIcon className="size-4" />
            Compras
          </Button>
        }
      />
      <main data-tour="xml-zona" className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <input ref={fileInput} type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />

        <div className="mx-auto max-w-2xl space-y-4">
          {!parsed ? (
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); void readFile(e.dataTransfer.files[0]); }}
              className={cn("flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed p-16 text-center transition-colors hover:bg-muted/40", dragging && "border-primary bg-primary/5")}
            >
              <FileIcon className="size-8 text-muted-foreground" />
              <span className="text-sm font-medium">Arrastra el XML del SRI o haz clic para elegirlo</span>
              <span className="text-xs text-muted-foreground">Se crea la compra en borrador.</span>
            </button>
          ) : supplier || !suppliers || !people ? (
            <p className="text-center text-sm text-muted-foreground">Creando el borrador…</p>
          ) : person ? (
            <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
              <h2 className="text-base font-semibold">Aún no es proveedor</h2>
              <p><span className="font-medium">{person.name}</span> · RUC {ruc} ya está en Personas.</p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => addSupplierRole({ id: person._id }).catch((e: unknown) => setError(errorMessage(e, "No se pudo marcar como proveedor.")))}
                >
                  <UserPlusIcon className="size-4" />
                  Marcar como proveedor
                </Button>
                <Button size="sm" variant="ghost" onClick={reset}>Elegir otro archivo</Button>
              </div>
            </section>
          ) : (
            <section className="space-y-3 rounded-xl border bg-card p-5 text-sm">
              <h2 className="text-base font-semibold">Proveedor nuevo</h2>
              <p><span className="font-medium">{parsed.invoice.supplier.name}</span> · RUC {parsed.invoice.supplier.ruc}</p>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => setSupplierOpen(true)}>
                  <UserPlusIcon className="size-4" />
                  Crear proveedor
                </Button>
                <Button size="sm" variant="ghost" onClick={reset}>Elegir otro archivo</Button>
              </div>
            </section>
          )}
          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          )}
        </div>
      </main>

      {parsed && suppliers && people && !supplier && !person && (
        <ClienteForm
          key={parsed.invoice.accessKey || parsed.fileName}
          fixedType="Proveedor"
          defaults={{
            name: parsed.invoice.supplier.name,
            documentId: parsed.invoice.supplier.ruc,
            company: parsed.invoice.supplier.tradeName,
            address: parsed.invoice.supplier.address,
          }}
          open={supplierOpen}
          onOpenChange={setSupplierOpen}
        />
      )}
    </div>
  );
}
