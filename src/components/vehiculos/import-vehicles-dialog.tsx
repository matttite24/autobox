"use client";

import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { usePeople } from "@/hooks/use-people";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { autoMapVehicles, buildVehicles, VEHICLE_FIELDS, type VehicleFieldKey, type VehicleMapping } from "@convex/lib/importVehicles";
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
import { useAssetConfig } from "@/hooks/use-asset-config";
import { downloadCsvTemplate } from "@/lib/csv";
import { readImportFile, type SourceSheet } from "@/lib/import-file";

const BATCH = 100;
const TITLES = { file: "Importar", map: "Conciliar columnas", review: "Revisar", done: "Importación terminada" };
type Step = keyof typeof TITLES;

function ImportVehicles({ orgId, onClose }: { orgId: Id<"organizations">; onClose: () => void }) {
  const config = useAssetConfig();
  const people = usePeople(orgId);
  const vehicles = useQuery(api.vehicles.get, { orgId });
  const bulkCreate = useMutation(api.vehicles.bulkCreate);
  const plural = config.assetLabelPlural.toLowerCase();

  // Solo los campos que este taller usa, con su nombre de identificador
  const used: Partial<Record<VehicleFieldKey, boolean>> = {
    year: config.useYear,
    color: config.useColor,
    vin: config.useVIN,
    serialNumber: config.useSerial,
    engineSize: config.useEngineSize,
    tireSize: config.useTireSize,
    mileage: config.useMileage,
    nextMileage: config.useMileage,
  };
  const fields = VEHICLE_FIELDS.filter((field) => used[field.key] !== false).map((field) =>
    field.key === "plate" ? { ...field, label: config.identifierLabel } : field,
  );

  const [step, setStep] = useState<Step>("file");
  const [sheets, setSheets] = useState<SourceSheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<VehicleMapping>(autoMapVehicles([]));
  const [createOwners, setCreateOwners] = useState(true);
  const [fixZeros, setFixZeros] = useState(true);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState({ created: 0, updated: 0, skipped: 0, owners: 0, pendingOwner: 0, noPlate: 0 });

  const sheet = sheets[sheetIndex];
  // Una columna de un campo que este taller no usa no se importa
  const effective = useMemo(
    () => Object.fromEntries(VEHICLE_FIELDS.map((f) => [f.key, fields.some((x) => x.key === f.key) ? mapping[f.key] : -1])) as VehicleMapping,
    [fields, mapping],
  );
  const rows = useMemo(
    () =>
      sheet
        ? buildVehicles(sheet.rows, effective, { createOwners, fixZeros, identifierLabel: config.identifierLabel, people: people ?? [], vehicles: (vehicles ?? []).map((v) => ({ ...v, owner: v.clientData?.name ?? v.pendingOwner })) })
        : [],
    [sheet, effective, createOwners, fixZeros, config.identifierLabel, people, vehicles],
  );
  const selected = selectedRows(rows, excluded, updateExisting);
  const incomplete = selected.filter((row) => !row.duplicateOf && row.warnings.length > 0).length;
  const updates = selected.filter((row) => row.duplicateOf).length;
  const newOwners = new Set(selected.flatMap((row) => row.newOwner ?? [])).size;

  const selectSheet = (list: SourceSheet[], index: number) => {
    setSheetIndex(index);
    setMapping(autoMapVehicles(list[index].headers));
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
    const total = { created: 0, updated: 0, skipped: 0, owners: 0, pendingOwner: 0, noPlate: 0 };
    try {
      // Por lotes, para no pasar el límite de una transacción
      for (let i = 0; i < selected.length; i += BATCH) {
        const res = await bulkCreate({ orgId, updateExisting, createOwners, items: selected.slice(i, i + BATCH).map((row) => row.data) });
        total.created += res.created;
        total.updated += res.updated;
        total.skipped += res.skipped;
        total.owners += res.owners;
        total.pendingOwner += res.pendingOwner;
        total.noPlate += res.noPlate;
      }
      setResult(total);
      setStep("done");
    } catch (err) {
      const partial = total.created + total.updated;
      setError(`${errorMessage(err, "No se pudo importar.")}${partial ? ` Ya se guardaron ${partial} ${plural}.` : ""}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{step === "file" ? `${TITLES.file} ${plural}` : TITLES[step]}</DialogTitle>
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
              <ColumnMapper fields={fields} sheet={sheet} mapping={mapping} onChange={setMapping} />
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={createOwners} onCheckedChange={(checked) => setCreateOwners(checked === true)} />
                Crear los propietarios que no estén en Personas
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={fixZeros} onCheckedChange={(checked) => setFixZeros(checked === true)} />
                Recuperar el cero inicial de cédulas y teléfonos
              </label>
            </>
          )}

          {step === "review" && incomplete > 0 && (
            <Alert variant="warning">
              <AlertDescription>
                <p>
                  <strong className="text-foreground">{incomplete}</strong> {incomplete === 1 ? "entrará" : "entrarán"} con datos pendientes. Los completas después con el filtro «Por completar».
                </p>
              </AlertDescription>
            </Alert>
          )}

          {step === "review" && (
            <ImportReview
              rows={rows}
              columns={[
                { label: config.identifierLabel, value: (row) => row.data.plate },
                { label: "Marca y modelo", value: (row) => [row.data.make, row.data.model, row.data.version].filter(Boolean).join(" ") },
                { label: "Propietario", value: (row) => (row.newOwner ? `${row.ownerLabel} (nuevo)` : row.ownerLabel) },
              ]}
              duplicatesLabel={`${config.assetLabelPlural} que ya existen (${config.identifierLabel.toLowerCase()})`}
              updateExisting={updateExisting}
              onUpdateExisting={setUpdateExisting}
              excluded={excluded}
              onExcluded={setExcluded}
            />
          )}

          {step === "done" && (
            <ImportSummary
              items={[
                ["Creados", result.created],
                ["Actualizados", result.updated],
                ["Omitidos", sheet.rows.length - result.created - result.updated],
                ["Propietarios nuevos", result.owners],
                ["Sin propietario", result.pendingOwner],
                [`Sin ${config.identifierLabel.toLowerCase()}`, result.noPlate],
              ]}
            />
          )}
        </div>
      </DialogPanel>

      <DialogFooter>
        {step === "file" && (
          <Button variant="ghost" className="sm:me-auto" onClick={() => {
            const sample: Partial<Record<VehicleFieldKey, string>> = { plate: "PBA-1234", make: "Chevrolet", model: "Sail", version: "LS", ownerName: "Juan Pérez", ownerDocument: "0912345678", ownerPhone: "0991234567", year: "2020", color: "Blanco", mileage: "45000" };
            const csv = [fields.map((f) => f.label), fields.map((f) => sample[f.key] ?? "")].map((line) => line.join(",")).join("\n");
            downloadCsvTemplate(csv, `plantilla_${plural}.csv`);
          }}>
            <FileDownloadIcon className="size-4" /> Plantilla de ejemplo
          </Button>
        )}
        {(step === "map" || step === "review") && (
          <Button variant="outline" disabled={busy} onClick={() => setStep(step === "map" ? "file" : "map")}>
            Atrás
          </Button>
        )}
        {step === "map" && (
          <Button disabled={(mapping.plate < 0 && mapping.make < 0) || people === undefined || vehicles === undefined} onClick={() => setStep("review")}>
            Continuar
          </Button>
        )}
        {step === "review" && (
          <Button disabled={selected.length === 0} loading={busy} onClick={handleImport}>
            {!updates ? `Importar ${selected.length}` : updates === selected.length ? `Actualizar ${updates}` : `Importar ${selected.length - updates} y actualizar ${updates}`}
            {newOwners > 0 && ` · ${newOwners} ${newOwners === 1 ? "propietario nuevo" : "propietarios nuevos"}`}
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

export function ImportVehiclesDialog({ orgId }: { orgId: Id<"organizations"> }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} disablePointerDismissal>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="shrink-0 gap-2" aria-label="Importar">
            <Upload01Icon className="size-4" />
            <span className="hidden sm:inline">Importar</span>
          </Button>
        }
      />
      <DialogPopup className="sm:max-w-3xl">
        {/* El contenido se desmonta al cerrar: cada importación empieza de cero */}
        {open && <ImportVehicles orgId={orgId} onClose={() => setOpen(false)} />}
      </DialogPopup>
    </Dialog>
  );
}
