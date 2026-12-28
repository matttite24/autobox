import { OptionText } from "@/components/finanzas/bank-option";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Desplegable del UI kit para una lista simple de opciones. */
export function SelectField<T extends string | number>({
  id,
  label,
  value,
  options,
  onChange,
  className,
}: {
  id?: string;
  /** Nombre accesible cuando no hay un <Label htmlFor> asociado. */
  label?: string;
  value: T;
  /** Con `detail`, la lista muestra `name` y debajo el dato que lo distingue; el campo muestra `label`. */
  options: { value: T; label: string; name?: string; detail?: string }[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <Select items={options} value={value} onValueChange={(next) => next !== null && onChange(next as T)}>
      <SelectTrigger id={id} aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectPopup alignItemWithTrigger={false}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            <OptionText option={option} />
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  );
}
