import { ChevronRightIcon } from "@/components/icons";
import { SelectField } from "@/components/ui/select-field";
import type { SourceSheet } from "@/lib/import-file";

/** Conciliación: para cada campo de destino se elige la columna del archivo y se ve un ejemplo. */
export function ColumnMapper<K extends string>({
  fields,
  sheet,
  mapping,
  onChange,
}: {
  fields: readonly { key: K; label: string; required?: boolean }[];
  sheet: SourceSheet;
  mapping: Record<K, number>;
  onChange: (mapping: Record<K, number>) => void;
}) {
  const sample = (column: number) => sheet.rows.find((row) => row.cells[column])?.cells[column] ?? "";

  return (
    <div className="divide-y rounded-xl border">
      <div className="grid grid-cols-[1fr_1rem_1fr] items-center gap-3 px-3 py-2 text-xs font-medium text-muted-foreground">
        <span>Columna de tu archivo</span>
        <span />
        <span>Campo en Autobox</span>
      </div>
      {fields.map((field) => {
        const column = mapping[field.key];
        return (
          <div key={field.key} className="grid grid-cols-[1fr_1rem_1fr] items-center gap-3 px-3 py-2">
            <div className="min-w-0">
              <SelectField
                label={`Columna para ${field.label}`}
                value={column}
                options={[{ value: -1, label: "No importar" }, ...sheet.headers.map((header, i) => ({ value: i, label: header }))]}
                onChange={(next) => onChange({ ...mapping, [field.key]: next })}
              />
              {column >= 0 && <p className="mt-1 truncate text-xs text-muted-foreground">Ej: {sample(column) || "vacío"}</p>}
            </div>
            <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden="true" />
            <span className="text-sm font-medium">
              {field.label}
              {field.required && <span className="text-destructive-foreground"> *</span>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
