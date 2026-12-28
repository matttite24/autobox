"use client";

import { useState } from "react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

const parse = (value: string) => (value ? new Date(`${value}T00:00:00`) : undefined);

/** Fecha con el calendario del kit. Recibe y entrega "yyyy-MM-dd" ("" sin fecha), como un input de fecha. */
export function DateField({
  value,
  onChange,
  onClose,
  min,
  max,
  clearable = false,
  className,
  ...props
}: {
  value: string;
  onChange: (value: string) => void;
  /** Al cerrar el calendario (p. ej. para reordenar una lista sin que salte mientras se elige). */
  onClose?: () => void;
  min?: string;
  max?: string;
  /** Permite dejar el campo sin fecha. */
  clearable?: boolean;
  className?: string;
  id?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = parse(value);
  const from = parse(min ?? "");
  const to = parse(max ?? "");
  const year = new Date().getFullYear();
  const change = (next: boolean) => {
    setOpen(next);
    if (!next) onClose?.();
  };

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger
        render={
          <Button type="button" variant="outline" className={cn("w-full justify-start gap-2 font-normal", className)} {...props}>
            <CalendarIcon className="size-4 text-muted-foreground" />
            {selected ? format(selected, "dd/MM/yyyy") : <span className="text-muted-foreground">Seleccionar fecha</span>}
          </Button>
        }
      />
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={es}
          captionLayout="dropdown"
          startMonth={from ?? new Date(year - 60, 0)}
          endMonth={to ?? new Date(year + 5, 11)}
          defaultMonth={selected ?? to}
          selected={selected}
          disabled={[...(from ? [{ before: from }] : []), ...(to ? [{ after: to }] : [])]}
          onSelect={(date) => {
            if (!date) return;
            onChange(format(date, "yyyy-MM-dd"));
            change(false);
          }}
        />
        {clearable && value && (
          <div className="border-t p-2">
            <Button type="button" variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={() => { onChange(""); change(false); }}>
              Quitar fecha
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
