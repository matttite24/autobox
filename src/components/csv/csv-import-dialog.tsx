"use client";

import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { toastManager } from "@/components/ui/toast";
import {
  Dialog,
  DialogTrigger,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Upload01Icon, FileDownloadIcon, Cancel01Icon, CheckmarkCircle02Icon, AlertCircleIcon, Alert01Icon } from "hugeicons-react";
import { cn } from "@/lib/utils";
import { downloadCsvTemplate, type ParsedCsvRow } from "@/lib/csv";

export type CsvPreviewColumn<T> = {
  header: string;
  align?: "left" | "right" | "center";
  className?: string;
  render: (data: T) => ReactNode;
};

type CsvImportDialogProps<T> = {
  title: string;
  description: ReactNode;
  templateCsv: string;
  templateFilename: string;
  parse: (text: string) => ParsedCsvRow<T>[];
  columns: CsvPreviewColumn<T>[];
  onImport: (items: T[]) => Promise<{ created: number; skipped: number }>;
  // Advertencia por fila (p. ej. "Ya existe en almacén"); la fila sigue siendo
  // importable pero se resalta para revisión y puede excluirse con su checkbox.
  getWarning?: (data: T) => string | null;
  // Textos según la entidad: "productos creados", "omitidos por SKU duplicado", "Importar N productos"
  createdLabel: string;
  skippedLabel: string;
  importLabel: (count: number) => string;
  popupClassName?: string;
};

const ALIGN_CLASS = { left: "text-left", right: "text-right", center: "text-center" } as const;

export function CsvImportDialog<T>({
  title,
  description,
  templateCsv,
  templateFilename,
  parse,
  columns,
  onImport,
  getWarning,
  createdLabel,
  skippedLabel,
  importLabel,
  popupClassName,
}: CsvImportDialogProps<T>) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<ParsedCsvRow<T>[]>([]);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ created: number; skipped: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = (file: File) => {
    setResult(null);
    setExcluded(new Set());
    const reader = new FileReader();
    reader.onload = (e) => setRows(parse(e.target?.result as string));
    reader.readAsText(file);
  };

  const reset = () => { setRows([]); setResult(null); setExcluded(new Set()); };

  const validRows = rows.filter((r) => r.valid);
  const invalidRows = rows.filter((r) => !r.valid);
  const toImport = validRows.filter((r) => !excluded.has(r.line));
  const warningCount = getWarning ? toImport.filter((r) => getWarning(r.data)).length : 0;

  const toggleRow = (line: number) => {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(line)) next.delete(line);
      else next.add(line);
      return next;
    });
  };

  const toggleAll = () => {
    setExcluded((prev) =>
      prev.size === 0 ? new Set(validRows.map((r) => r.line)) : new Set()
    );
  };

  const handleImport = async () => {
    if (!toImport.length) return;
    setLoading(true);
    try {
      const res = await onImport(toImport.map((r) => r.data));
      setResult(res);
      setRows([]);
      setExcluded(new Set());
    } catch (e: unknown) {
      toastManager.add({ type: "error", title: "Error al importar", description: (e as Error).message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) reset(); }}>
      <DialogTrigger render={
        <Button variant="outline" size="sm" className="shrink-0 gap-2">
          <Upload01Icon className="size-4" />
          <span className="hidden sm:inline">Importar CSV</span>
        </Button>
      } />

      <DialogPopup className={cn("sm:max-w-2xl", popupClassName)}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <DialogPanel>
          {/* ── Resultado ── */}
          {result && (
            <div className="flex flex-col items-center gap-4 py-8 text-center">
              <div className="flex size-14 items-center justify-center rounded-full bg-success/10">
                <CheckmarkCircle02Icon className="size-7 text-success-foreground" />
              </div>
              <div className="space-y-1">
                <p className="font-semibold">¡Importación completada!</p>
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{result.created}</span> {createdLabel}.
                  {result.skipped > 0 && (
                    <> <span className="font-medium text-warning-foreground">{result.skipped}</span> {skippedLabel}.</>
                  )}
                </p>
              </div>
              <DialogClose render={<Button size="sm" />}>
                Cerrar
              </DialogClose>
            </div>
          )}

          {/* ── Drop zone ── */}
          {!result && rows.length === 0 && (
            <div
              role="button"
              tabIndex={0}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed p-12 text-center transition-colors",
                dragging ? "border-primary bg-primary/5" : "border-border hover:border-primary/40 hover:bg-muted/30"
              )}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files[0];
                if (file?.name.endsWith(".csv")) handleFile(file);
              }}
              onClick={() => fileRef.current?.click()}
              onKeyDown={(e) => e.key === "Enter" && fileRef.current?.click()}
            >
              <div className="flex size-12 items-center justify-center rounded-xl border bg-muted/50">
                <Upload01Icon className="size-6 text-muted-foreground" />
              </div>
              <div>
                <p className="text-sm font-medium">Arrastra tu archivo CSV aquí</p>
                <p className="mt-1 text-xs text-muted-foreground">o haz clic para seleccionarlo · solo .csv</p>
              </div>
              <input
                ref={fileRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
              />
            </div>
          )}

          {/* ── Panel de revisión ── */}
          {!result && rows.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{toImport.length}</span> a importar
                  {excluded.size > 0 && (
                    <> · <span className="font-medium">{excluded.size}</span> excluidos</>
                  )}
                  {invalidRows.length > 0 && (
                    <> · <span className="font-medium text-destructive-foreground">{invalidRows.length}</span> con errores</>
                  )}
                </p>
                <Button variant="ghost" size="sm" className="gap-1.5 text-xs" onClick={reset}>
                  <Cancel01Icon className="size-3.5" />
                  Cambiar archivo
                </Button>
              </div>

              <div className="overflow-hidden rounded-xl border">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-10 bg-muted/90 backdrop-blur-sm">
                      <tr>
                        <th className="w-8 px-3 py-2">
                          <Checkbox
                            aria-label="Incluir todos"
                            checked={excluded.size === 0}
                            indeterminate={excluded.size > 0 && excluded.size < validRows.length}
                            onCheckedChange={toggleAll}
                          />
                        </th>
                        <th className="px-3 py-2 text-left font-medium text-muted-foreground">#</th>
                        {columns.map((col) => (
                          <th
                            key={col.header}
                            className={cn("px-3 py-2 font-medium text-muted-foreground", ALIGN_CLASS[col.align ?? "left"])}
                          >
                            {col.header}
                          </th>
                        ))}
                        <th className="px-3 py-2 text-center font-medium text-muted-foreground">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((row) => {
                        const warning = row.valid && getWarning ? getWarning(row.data) : null;
                        const isExcluded = excluded.has(row.line);
                        return (
                          <tr
                            key={row.line}
                            className={cn(
                              "transition-colors",
                              !row.valid && "bg-destructive/5",
                              warning && !isExcluded && "bg-warning/5",
                              isExcluded && "opacity-45"
                            )}
                          >
                            <td className="px-3 py-2">
                              {row.valid && (
                                <Checkbox
                                  aria-label={`Incluir fila ${row.line}`}
                                  checked={!isExcluded}
                                  onCheckedChange={() => toggleRow(row.line)}
                                />
                              )}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground">{row.line}</td>
                            {columns.map((col) => (
                              <td
                                key={col.header}
                                className={cn("px-3 py-2", ALIGN_CLASS[col.align ?? "left"], col.className)}
                              >
                                {col.render(row.data)}
                              </td>
                            ))}
                            <td className="px-3 py-2 text-center">
                              {!row.valid ? (
                                <span className="text-destructive-foreground">{row.errors[0]}</span>
                              ) : warning ? (
                                <span className="inline-flex items-center gap-1 text-warning-foreground">
                                  <Alert01Icon className="size-3.5 shrink-0" />
                                  {warning}
                                </span>
                              ) : (
                                <CheckmarkCircle02Icon className="mx-auto size-4 text-success-foreground" />
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {(invalidRows.length > 0 || warningCount > 0) && (
                <div className="flex items-start gap-2 rounded-lg border border-warning/20 bg-warning/5 px-3 py-2.5 text-xs text-warning-foreground">
                  <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
                  <p>
                    {invalidRows.length > 0 && (
                      <>Las filas con errores se omitirán. </>
                    )}
                    {warningCount > 0 && (
                      <>{warningCount} filas tienen advertencias: revísalas o desmárcalas antes de importar. </>
                    )}
                    Se importarán <strong>{toImport.length}</strong> registros.
                  </p>
                </div>
              )}
            </div>
          )}
        </DialogPanel>

        {!result && (
          <DialogFooter variant="default">
            <Button
              variant="ghost"
              size="sm"
              className="mr-auto gap-2"
              onClick={() => downloadCsvTemplate(templateCsv, templateFilename)}
            >
              <FileDownloadIcon className="size-4" />
              Descargar plantilla
            </Button>
            <DialogClose render={<Button variant="outline" size="sm" />}>
              Cancelar
            </DialogClose>
            <Button
              size="sm"
              disabled={toImport.length === 0 || loading}
              onClick={handleImport}
            >
              {loading ? "Importando…" : rows.length === 0 ? "Importar" : importLabel(toImport.length)}
            </Button>
          </DialogFooter>
        )}
      </DialogPopup>
    </Dialog>
  );
}
