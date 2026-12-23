"use client";

import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { autoMap, buildPeople, PERSON_FIELDS, type Mapping, type Role } from "@convex/lib/importPeople";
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

const TEMPLATE = `nombre,documento,tipo,telefono,correo,empresa,direccion,notas
Juan Pérez,0912345678,Cliente,0991234567,juan@email.com,,Av. Principal 123,
Repuestos Andina,1791234567001,Cliente/Proveedor,022345678,ventas@andina.com,Repuestos Andina Cía.,,`;

const BATCH = 200;
const PLURAL = { Cliente: "clientes", Proveedor: "proveedores", Trabajador: "trabajadores" } as const;
const TITLES = { file: "Importar personas", map: "Conciliar columnas", review: "Revisar", done: "Importación terminada" };
type Step = keyof typeof TITLES;

function ImportPeople({ orgId, onClose }: { orgId: Id<"organizations">; onClose: () => void }) {
  const existing = useQuery(api.clients.get, { orgId });
  const bulkCreate = useMutation(api.clients.bulkCreate);

  const [step, setStep] = useState<Step>("file");
  const [sheets, setSheets] = useState<SourceSheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<Mapping>(autoMap([]));
  // Sin valor inicial: hay que elegirlo, para no importar proveedores como clientes
  const [defaultRole, setDefaultRole] = useState<Role | "">("");
  const [fixZeros, setFixZeros] = useState(true);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState({ created: 0, updated: 0, skipped: 0 });

  const sheet = sheets[sheetIndex];
  const rows = useMemo(
    () => (sheet ? buildPeople(sheet.rows, mapping, { defaultRole: defaultRole || "Cliente", fixZeros, existing: existing ?? [] }) : []),
    [sheet, mapping, defaultRole, fixZeros, existing],
  );
  const selected = selectedRows(rows, excluded, updateExisting);
  const updates = selected.filter((row) => row.duplicateOf).length;
  const needsRole = !defaultRole && rows.some((row) => row.errors.length === 0 && !row.data.roles);
  // Cómo quedarán las personas nuevas; las que ya existen conservan su tipo
  const byRole = (["Cliente", "Proveedor", "Trabajador"] as const)
    .map((role) => [role, selected.filter((row) => !row.duplicateOf && (row.data.roles ?? [row.data.type]).includes(role)).length] as const)
    .filter(([, count]) => count > 0);

  const selectSheet = (list: SourceSheet[], index: number) => {
    setSheetIndex(index);
    setMapping(autoMap(list[index].headers));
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
    const total = { created: 0, updated: 0, skipped: 0 };
    try {
      // Por lotes, para no pasar el límite de una transacción
      for (let i = 0; i < selected.length; i += BATCH) {
        const res = await bulkCreate({ orgId, updateExisting, items: selected.slice(i, i + BATCH).map((row) => row.data) });
        total.created += res.created;
        total.updated += res.updated;
        total.skipped += res.skipped;
      }
      setResult(total);
      setStep("done");
    } catch (err) {
      const partial = total.created + total.updated;
      setError(`${errorMessage(err, "No se pudo importar.")}${partial ? ` Ya se guardaron ${partial} personas.` : ""}`);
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
              <div className="grid gap-3 sm:grid-cols-2">
                {sheets.length > 1 && (
                  <div className="space-y-1 text-sm font-medium">
                    <p>Hoja</p>
                    <SelectField label="Hoja" value={sheetIndex} options={sheets.map((s, i) => ({ value: i, label: s.name }))} onChange={(next) => selectSheet(sheets, next)} />
                  </div>
                )}
                <div className="space-y-1 text-sm font-medium">
                  <p>{mapping.roles >= 0 ? "Tipo si la celda está vacía" : "Importar como"}</p>
                  <SelectField
                    label="Tipo de persona"
                    value={defaultRole}
                    options={[{ value: "", label: "Elige: cliente, proveedor o trabajador" }, ...(["Cliente", "Proveedor", "Trabajador"] as const).map((role) => ({ value: role, label: role }))]}
                    onChange={(next) => setDefaultRole(next as Role | "")}
                  />
                </div>
              </div>
              <ColumnMapper fields={PERSON_FIELDS} sheet={sheet} mapping={mapping} onChange={setMapping} />
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={fixZeros} onCheckedChange={(checked) => setFixZeros(checked === true)} />
                Recuperar el cero inicial de cédulas y teléfonos
              </label>
            </>
          )}

          {step === "review" && byRole.length > 0 && (
            <Alert variant="warning">
              <AlertDescription>
                <p>
                  Se crearán{" "}
                  <strong className="text-foreground">
                    {byRole.map(([role, count]) => `${count} ${count === 1 ? role.toLowerCase() : PLURAL[role]}`).join(" y ")}
                  </strong>
                  . Si el tipo no es correcto, vuelve atrás y cámbialo.
                </p>
              </AlertDescription>
            </Alert>
          )}

          {step === "review" && (
            <ImportReview
              rows={rows}
              columns={[
                { label: "Nombre", value: (row) => row.data.name },
                { label: "CI / RUC", value: (row) => row.data.documentId },
                { label: "Teléfono", value: (row) => row.data.phone },
              ]}
              duplicatesLabel="Personas que ya existen (mismo CI/RUC)"
              updateExisting={updateExisting}
              onUpdateExisting={setUpdateExisting}
              excluded={excluded}
              onExcluded={setExcluded}
            />
          )}

          {step === "done" && (
            <ImportSummary
              items={[
                ["Creadas", result.created],
                ["Actualizadas", result.updated],
                ["Omitidas", sheet.rows.length - result.created - result.updated],
              ]}
            />
          )}
        </div>
      </DialogPanel>

      <DialogFooter>
        {step === "file" && (
          <Button variant="ghost" className="sm:me-auto" onClick={() => downloadCsvTemplate(TEMPLATE, "plantilla_personas.csv")}>
            <FileDownloadIcon className="size-4" /> Plantilla de ejemplo
          </Button>
        )}
        {(step === "map" || step === "review") && (
          <Button variant="outline" disabled={busy} onClick={() => setStep(step === "map" ? "file" : "map")}>
            Atrás
          </Button>
        )}
        {step === "map" && (
          <Button disabled={mapping.name < 0 || needsRole || existing === undefined} onClick={() => setStep("review")}>
            Continuar
          </Button>
        )}
        {step === "review" && (
          <Button disabled={selected.length === 0} loading={busy} onClick={handleImport}>
            {!updates ? `Importar ${selected.length}` : updates === selected.length ? `Actualizar ${updates}` : `Importar ${selected.length - updates} y actualizar ${updates}`}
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

export function ImportPeopleDialog({ orgId }: { orgId: Id<"organizations"> }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} disablePointerDismissal>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" className="shrink-0 gap-2" aria-label="Importar personas">
            <Upload01Icon className="size-4" />
            <span className="hidden sm:inline">Importar</span>
          </Button>
        }
      />
      <DialogPopup className="sm:max-w-3xl">
        {/* El contenido se desmonta al cerrar: cada importación empieza de cero */}
        {open && <ImportPeople orgId={orgId} onClose={() => setOpen(false)} />}
      </DialogPopup>
    </Dialog>
  );
}
