"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StarIcon } from "@/components/icons";

/** Código para un producto que llega sin ninguno. */
export const autoCode = () => `P-${Date.now().toString(36).toUpperCase().slice(-6)}`;

/** Código editable de un producto nuevo, con un botón para generarlo. */
export function CodeInput({ label, value, onChange, onCommit }: { label: string; value: string; onChange: (value: string) => void; onCommit: (value: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Input
        size="sm"
        className="min-w-0 flex-1 font-mono"
        aria-label={label}
        placeholder="Sin código"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={() => onCommit(value)}
      />
      <Button
        type="button"
        size="icon-sm"
        variant="outline"
        aria-label={`Generar código: ${label}`}
        title="Generar código"
        onClick={() => {
          const code = autoCode();
          onChange(code);
          onCommit(code);
        }}
      >
        <StarIcon className="size-4" />
      </Button>
    </div>
  );
}
