import { formatDayTime } from "@/lib/format-day";
import * as money from "@convex/lib/money";

export const when = (at?: number) => (at ? formatDayTime(at) : "—");

export function Difference({ value }: { value?: number }) {
  if (value === undefined) return <span className="text-muted-foreground">—</span>;
  if (value === 0) return <span className="text-muted-foreground">Cuadrada</span>;
  return (
    <span className={value > 0 ? "text-warning-foreground" : "text-destructive-foreground"}>
      {value > 0 ? "Sobran" : "Faltan"} {money.format(Math.abs(value))}
    </span>
  );
}
