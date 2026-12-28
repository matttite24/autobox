import * as money from "@convex/lib/money";
import { ArrowLeftRightIcon, CreditCardIcon } from "@/components/icons";

type Line = { name: string; amount: number };

/** Transferencias por cuenta y tarjetas por red. Informativo: ese dinero ya está registrado en Bancos. */
export function CollectionTotals({ transferencias = 0, tarjetas = 0, cuentas = [], redes = [] }: { transferencias?: number; tarjetas?: number; cuentas?: Line[]; redes?: Line[] }) {
  return (
    <div className="divide-y rounded-2xl border">
      {([
        ["Transferencias", transferencias, cuentas, ArrowLeftRightIcon],
        ["Tarjetas", tarjetas, redes, CreditCardIcon],
      ] as const).map(([label, total, lines, Icon]) => (
        <div key={label} className="px-3 py-2.5 text-sm">
          <div className="flex items-center justify-between gap-3 font-medium">
            <span className="flex items-center gap-2"><Icon size={16} aria-hidden="true" />{label}</span>
            <span className="tabular-nums">{money.format(total)}</span>
          </div>
          {lines.map((line) => (
            <div key={line.name} className="mt-1 flex justify-between gap-3 pl-6 text-muted-foreground">
              <span className="min-w-0 truncate">{line.name}</span>
              <span className="tabular-nums">{money.format(line.amount)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
