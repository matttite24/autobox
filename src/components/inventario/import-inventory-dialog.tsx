"use client";

import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { autoMapItems, buildItems, groupItems, ITEM_FIELDS, type ItemMapping } from "@convex/lib/importInventory";
/** Productos por tanda: por debajo del tope del servidor, para no acercarse al límite de tiempo. */
const BATCH = 100;
import * as money from "@convex/lib/money";
import { FileDownloadIcon, Upload01Icon } from "hugeicons-react";
import { ColumnMapper } from "@/components/import/column-mapper";
import { FileDrop } from "@/components/import/file-drop";
import { SelectField } from "@/components/ui/select-field";
import { ImportReview, ImportSummary, selectedRows } from "@/components/import/import-review";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { downloadCsvTemplate } from "@/lib/csv";
import { readImportFile, type SourceSheet } from "@/lib/import-file";

const TEMPLATE = `nombre,numero de parte,parte alterno,sku,categoria,cantidad,stock minimo,costo,precio de venta,proveedor,ubicacion
Filtro de aceite,90915-YZZE1,"PH3593A, W67/1",FIL-001,Filtros,5,2,3.20,7.50,Distribuidora Uno,A1
Filtro de aceite,90915-YZZE1,,FIL-001,Filtros,3,,3.60,,Repuestos Dos,`;

const TITLES = { file: "Importar productos", map: "Conciliar columnas", review: "Revisar", done: "Importación terminada" };
type Step = keyof typeof TITLES;

function ImportInventory({ orgId, onClose }: { orgId: Id<"organizations">; onClose: () => void }) {
  const existing = useQuery(api.inventory.importIndex, { orgId });
  const importItems = useMutation(api.inventory.importItems);

  const [step, setStep] = useState<Step>("file");
  const [sheets, setSheets] = useState<SourceSheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<ItemMapping>(autoMapItems([]));
  const [addStock, setAddStock] = useState(false);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState({ created: 0, updated: 0, skipped: 0, lots: 0, suppliers: 0 });

  const sheet = sheets[sheetIndex];
  const rows = useMemo(() => (sheet ? buildItems(sheet.rows, mapping, existing ?? []) : []), [sheet, mapping, existing]);
  const selected = selectedRows(rows, excluded, updateExisting);
  const products = useMemo(() => groupItems(selected), [selected]);
  const updates = groupItems(selected.filter((row) => row.duplicateOf)).length;

  const selectSheet = (list: SourceSheet[], index: number) => {
    setSheetIndex(index);
    setMapping(autoMapItems(list[index].headers));
    setExcluded(new Set());
  };

  const handleFile = async (file: File) => {
    setBusy(true);
    setError("");
    try {
      const list = await readImportFile(file);
      if (list.length === 0) throw new Error("El archivo no tiene una cabecera y al menos una fila de datos.");
      setSheets(list);
      selectSheet(list, 0);
      setStep("map");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo leer el archivo.");
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    setBusy(true);
    setError("");
    const total = { created: 0, updated: 0, skipped: 0, lots: 0, suppliers: 0 };
    try {
      // Por lotes, para no pasar el límite de una transacción
      for (let i = 0; i < products.length; i += BATCH) {
        const res = await importItems({ orgId, updateExisting, addStock, items: products.slice(i, i + BATCH) });
        for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += res[key];
      }
      setResult(total);
      setStep("done");
    } catch (err) {
      const partial = total.created + total.updated;
      setError(`${errorMessage(err, "No se pudo importar.")}${partial ? ` Ya se guardaron ${partial} productos.` : ""}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{TITLES[step]}</DialogTitle>
        {sheet && step !== "done" && (
          <p className="text-sm text-muted-foreground">
            {sheet.rows.length} filas · {sheet.name}
          </p>
        )}
      </DialogHeader>

      <DialogPanel>
        <div className="space-y-4">
          {error && (
            <Alert variant="error">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {step === "file" && <FileDrop onFile={handleFile} busy={busy} />}

          {step === "map" && sheet && (
            <>
              {sheets.length > 1 && (
                <div className="space-y-1 text-sm font-medium">
                    <p>Hoja</p>
                    <SelectField label="Hoja" value={sheetIndex} options={sheets.map((s, i) => ({ value: i, label: s.name }))} onChange={(next) => selectSheet(sheets, next)} />
                  </div>
              )}
              <ColumnMapper fields={ITEM_FIELDS} sheet={sheet} mapping={mapping} onChange={setMapping} />
              <p className="text-xs text-muted-foreground">
                Las filas del mismo producto (mismo SKU, código o número de parte) se juntan: cada una queda como un lote de su proveedor. Los proveedores que no existan se crean.
              </p>
            </>
          )}

          {step === "review" && (
            <>
              <ImportReview
                rows={rows}
                columns={[
                  { label: "Nombre", value: (row) => row.data.name },
                  { label: "Marca", value: (row) => row.data.brand },
                  { label: "Unidad", value: (row) => row.data.unit },
                  { label: "N° de parte", value: (row) => row.data.partNumber ?? row.data.sku },
                  { label: "Cant.", value: (row) => row.data.lots[0]?.quantity },
                  { label: "Costo", value: (row) => (row.data.costPrice === undefined ? "" : money.format(row.data.costPrice)) },
                  { label: "Proveedor", value: (row) => row.data.lots[0]?.supplier },
                ]}
                status={(row) => (row.joins && !row.duplicateOf ? `Otro lote de la fila ${row.joins}` : undefined)}
                duplicatesLabel="Productos que ya existen"
                updateExisting={updateExisting}
                onUpdateExisting={setUpdateExisting}
                excluded={excluded}
                onExcluded={setExcluded}
              />
              {updates > 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox checked={addStock} onCheckedChange={(checked) => setAddStock(checked === true)} />
                  Sumar sus cantidades al stock como lotes nuevos
                </label>
              )}
            </>
          )}

          {step === "done" && (
            <ImportSummary
              items={[
                ["Creados", result.created],
                ["Actualizados", result.updated],
                ["Lotes", result.lots],
                ["Proveedores nuevos", result.suppliers],
                ["Omitidos", result.skipped],
              ]}
            />
          )}
        </div>
      </DialogPanel>

      <DialogFooter>
        {step === "file" && (
          <Button variant="ghost" className="sm:me-auto" onClick={() => downloadCsvTemplate(TEMPLATE, "plantilla_productos.csv")}>
            <FileDownloadIcon className="size-4" /> Plantilla de ejemplo
          </Button>
        )}
        {(step === "map" || step === "review") && (
          <Button variant="outline" disabled={busy} onClick={() => setStep(step === "map" ? "file" : "map")}>
            Atrás
          </Button>
        )}
        {step === "map" && (
          <Button disabled={mapping.name < 0 || existing === undefined} onClick={() => setStep("review")}>
            Continuar
          </Button>
        )}
        {step === "review" && (
          <Button disabled={selected.length === 0} loading={busy} onClick={handleImport}>
            {`Importar ${products.length} ${products.length === 1 ? "producto" : "productos"}`}
          </Button>
        )}
        {(step === "done" || step === "file") && (
          <Button variant={step === "done" ? "default" : "outline"} onClick={onClose}>
            {step === "done" ? "Listo" : "Cancelar"}
          </Button>
        )}
      </DialogFooter>
    </>
  );
}

export function ImportInventoryDialog({ orgId }: { orgId: Id<"organizations"> }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} disablePointerDismissal>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="shrink-0 gap-2" aria-label="Importar productos">
            <Upload01Icon className="size-4" />
            <span className="hidden sm:inline">Importar</span>
          </Button>
        }
      />
      <DialogPopup className="sm:max-w-3xl">
        {/* El contenido se desmonta al cerrar: cada importación empieza de cero */}
        {open && <ImportInventory orgId={orgId} onClose={() => setOpen(false)} />}
      </DialogPopup>
    </Dialog>
  );
}
