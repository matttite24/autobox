"use client";

import {
  NumberField,
  NumberFieldDecrement,
  NumberFieldGroup,
  NumberFieldIncrement,
  NumberFieldInput,
} from "@/components/ui/number-field";

type NumberInputProps = {
  id?: string;
  /** Acepta "" (campo vacío) para no cambiar el estado de los formularios existentes. */
  value: number | string;
  onValueChange: (value: number | "") => void;
  min?: number;
  max?: number;
  step?: number;
  autoFocus?: boolean;
  placeholder?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  /** Botones − / +. Desactívalos para un campo numérico simple (p. ej. precios). */
  controls?: boolean;
};

export function NumberInput({ value, onValueChange, autoFocus, placeholder, onKeyDown, controls = true, ...props }: NumberInputProps) {
  const numeric = value === "" || Number.isNaN(Number(value)) ? null : Number(value);
  return (
    <NumberField
      locale="en-US"
      value={numeric}
      onValueChange={(next) => onValueChange(next ?? "")}
      {...props}
    >
      <NumberFieldGroup>
        {controls && <NumberFieldDecrement />}
        <NumberFieldInput
          autoFocus={autoFocus}
          placeholder={placeholder}
          onKeyDown={onKeyDown}
          className={controls ? undefined : "text-start"}
        />
        {controls && <NumberFieldIncrement />}
      </NumberFieldGroup>
    </NumberField>
  );
}
