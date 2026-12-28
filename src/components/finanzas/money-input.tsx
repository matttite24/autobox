"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";

/** Miles separados mientras se escribe: "1234.5" → "1,234.5". */
const grouped = (raw: string) => {
  const [int, decimals] = raw.split(".");
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (decimals === undefined ? "" : `.${decimals}`);
};

/** Campo de dinero: muestra "$ 1,234.50" y entrega el número sin formato ("1234.5"). */
export function MoneyInput({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const [focused, setFocused] = useState(false);
  const shown = !value ? "" : focused ? grouped(value) : grouped(Number(value).toFixed(2));
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-muted-foreground" aria-hidden="true">$</span>
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0.00"
        className="pl-4 text-right text-lg font-semibold tabular-nums"
        value={shown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          const raw = e.target.value.replace(/,/g, "");
          // Solo dígitos, un punto y dos decimales
          if (/^\d{0,9}(\.\d{0,2})?$/.test(raw)) onChange(raw);
        }}
      />
    </div>
  );
}
