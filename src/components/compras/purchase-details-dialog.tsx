"use client";

import { searchMatcher } from "@convex/lib/searchText";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { ClienteForm } from "@/components/clientes/cliente-form";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogClose, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toastManager } from "@/components/ui/toast";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { DOCUMENT_TYPES, type DocumentType } from "@/lib/purchase-document";
import { PlusSignIcon, Search01Icon, Tick02Icon } from "hugeicons-react";

const TYPE_ITEMS = DOCUMENT_TYPES.map((type) => ({ value: type, label: type }));

/**
 * Datos de la compra: proveedor, tipo y número de documento y fecha de compra.
 * Sin `purchase` crea una compra en borrador (los ítems se agregan en su pantalla); con `purchase` edita una que aún no se ha cargado.
 */
export function PurchaseDetailsDialog({ open, onOpenChange, purchase }: { open: boolean; onOpenChange: (open: boolean) => void; purchase?: Doc<"purchases"> }) {
  const { orgId } = useOrg();
  const router = useRouter();
  const createPurchase = useMutation(api.purchases.create);
  const updateDetails = useMutation(api.purchases.updateDetails);
  const isEdit = Boolean(purchase);
  const suppliers = useQuery(api.clients.get, orgId ? { orgId, type: "Proveedor" } : "skip");

  const [supplierSearch, setSupplierSearch] = useState("");
  const [supplierId, setSupplierId] = useState<Id<"clients"> | undefined>();
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [docType, setDocType] = useState<DocumentType>("Factura");
  const [issueDate, setIssueDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [saving, setSaving] = useState(false);
  const [creatingSupplier, setCreatingSupplier] = useState(false);

  const resetForm = () => {
    setSupplierSearch("");
    setSupplierId(undefined);
    setInvoiceNumber("");
    setDocType("Factura");
    setIssueDate(format(new Date(), "yyyy-MM-dd"));
    setSaving(false);
  };

  // Al abrir en modo edición parte de los datos actuales (ajuste de estado durante el render)
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && purchase) {
      setSupplierId(purchase.supplierId);
      setSupplierSearch("");
      setInvoiceNumber(purchase.number ?? "");
      setDocType((purchase.documentType as DocumentType | undefined) ?? "Factura");
      setIssueDate(format(new Date(purchase.issueDate), "yyyy-MM-dd"));
    }
  }

  const issueDateValue = new Date(`${issueDate}T00:00:00`);
  const term = supplierSearch.trim().toLowerCase();
  const matches = (suppliers ?? [])
    .filter((c) => searchMatcher(term)(c.name, c.documentId, c.company))
    .slice(0, 8);
  const selected = suppliers?.find((c) => c._id === supplierId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId || !selected) return;
    setSaving(true);
    try {
      if (purchase) {
        await updateDetails({
          id: purchase._id,
          documentType: docType,
          number: invoiceNumber.trim() || undefined,
          issueDate: issueDateValue.getTime(),
        });
        toastManager.add({ type: "success", title: "Datos actualizados" });
        onOpenChange(false);
        setSaving(false);
        return;
      }
      const id = await createPurchase({
        orgId,
        number: invoiceNumber.trim() || undefined,
        documentType: docType,
        supplierId: selected._id,
        supplierName: selected.name,
        issueDate: issueDateValue.getTime(),
        items: [],
      });
      toastManager.add({ type: "success", title: "Compra creada en borrador", description: "Agrega los ítems del documento." });
      onOpenChange(false);
      resetForm();
      router.push(`/compras/${id}`);
    } catch (error) {
      toastManager.add({ type: "error", title: isEdit ? "No se pudo actualizar" : "No se pudo crear la compra", description: errorMessage(error, "Inténtalo de nuevo.") });
      setSaving(false);
    }
  };

  const dateButton = (id: string, label: string) => (
    <Button id={id} type="button" variant="outline" className="w-full justify-start font-normal">
      {label}
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) resetForm(); }}>
      <DialogPopup className={cn("max-w-lg", creatingSupplier && "pointer-events-none !opacity-0")}>
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>{isEdit ? "Editar datos de la compra" : "Nueva compra"}</DialogTitle>
            <DialogDescription>{isEdit ? "Puedes cambiarlos mientras la compra no se haya cargado al inventario. El proveedor no se puede cambiar." : "Se crea en borrador: el inventario no cambia hasta que cargues la compra."}</DialogDescription>
          </DialogHeader>
          <DialogPanel className="grid gap-5">
      <section className="space-y-3">
        <Label htmlFor="supplier">Proveedor</Label>
        {isEdit && selected ? (
          // El proveedor de una compra existente no se cambia
          <div className="flex items-center gap-3 rounded-xl border bg-muted/30 px-4 py-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted font-bold text-muted-foreground">
              {selected.name[0]?.toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{selected.name}</span>
              {selected.documentId && <span className="block text-xs text-muted-foreground">RUC/CI: {selected.documentId}</span>}
            </span>
          </div>
        ) : selected ? (
          <button
            type="button"
            className="flex w-full items-center gap-3 rounded-xl border-2 border-primary bg-primary/5 px-4 py-3 text-left"
            onClick={() => { setSupplierId(undefined); setSupplierSearch(""); }}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
              {selected.name[0]?.toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{selected.name}</span>
              {selected.documentId && <span className="block text-xs text-muted-foreground">RUC/CI: {selected.documentId}</span>}
            </span>
            <span className="hidden text-xs text-muted-foreground sm:block">Cambiar</span>
            <Tick02Icon className="size-4 shrink-0 text-primary" />
          </button>
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Search01Icon className="pointer-events-none absolute left-3 top-1/2 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="supplier" autoFocus className="pl-9" placeholder="Buscar proveedor..." value={supplierSearch} onChange={(e) => setSupplierSearch(e.target.value)} />
            </div>
            <div className="max-h-52 space-y-1 overflow-y-auto">
              {matches.map((c) => (
                <button
                  key={c._id}
                  type="button"
                  onClick={() => setSupplierId(c._id)}
                  className="flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted/40"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold text-muted-foreground">{c.name[0]?.toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{c.name}</span>
                    {c.documentId && <span className="block text-xs text-muted-foreground">RUC/CI: {c.documentId}</span>}
                  </span>
                </button>
              ))}
              {suppliers !== undefined && matches.length === 0 && (
                <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">No se encontró al proveedor.</p>
              )}
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => setCreatingSupplier(true)}>
              <PlusSignIcon className="size-4" />
              Crear proveedor
            </Button>
          </div>
        )}
      </section>

      {selected && (
        <section className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <div className="space-y-2">
              <Label>Tipo de documento</Label>
              <Select value={docType} items={TYPE_ITEMS} onValueChange={(next) => next && setDocType(next as DocumentType)}>
                <SelectTrigger aria-label="Tipo de documento">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TYPE_ITEMS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="invoiceNumber">Nº de documento (opcional)</Label>
              <Input id="invoiceNumber" placeholder="Ej. 001-001-000123456" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="issueDate">Fecha de compra</Label>
            <Popover>
              <PopoverTrigger render={dateButton("issueDate", format(issueDateValue, "dd/MM/yyyy"))} />
              <PopoverContent className="w-auto p-2">
                <Calendar mode="single" selected={issueDateValue} onSelect={(date) => date && setIssueDate(format(date, "yyyy-MM-dd"))} />
              </PopoverContent>
            </Popover>
          </div>
        </section>
      )}

          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancelar</DialogClose>
            <Button type="submit" disabled={saving || !selected}>{saving ? "Guardando..." : isEdit ? "Guardar cambios" : "Crear compra"}</Button>
          </DialogFooter>
        </form>
      </DialogPopup>
      <ClienteForm
        fixedType="Proveedor"
        defaults={{ name: supplierSearch.trim() }}
        open={creatingSupplier}
        onOpenChange={setCreatingSupplier}
        onCreated={(id) => setSupplierId(id as Id<"clients">)}
      />
    </Dialog>
  );
}
