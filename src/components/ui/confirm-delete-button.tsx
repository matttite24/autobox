"use client";

import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Delete02Icon } from "hugeicons-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** Borrado en dos toques: el primero lo marca en rojo, el segundo borra. Si no se confirma, vuelve solo. */
export function ConfirmDeleteButton({
  onConfirm,
  label,
  children = <Delete02Icon />,
  armedChildren = <Delete02Icon />,
  className,
  hint = "Toca otra vez para borrar",
  ...props
}: Omit<ComponentProps<typeof Button>, "onClick" | "children"> & {
  onConfirm: () => void;
  /** Qué se borra, para lectores de pantalla. */
  label: string;
  children?: ReactNode;
  armedChildren?: ReactNode;
  hint?: string;
}) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [armed]);

  return (
    // Abierto mientras espera el segundo toque: en el teléfono no hay "pasar el cursor"
    <Tooltip open={armed}>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            {...props}
            aria-label={armed ? `Confirmar: ${label}` : label}
            className={cn(
              "text-muted-foreground hover:text-destructive-foreground",
              className,
              armed && "bg-destructive text-white hover:bg-destructive/90 hover:text-white",
            )}
            onBlur={() => setArmed(false)}
            onClick={(e) => {
              e.stopPropagation();
              if (!armed) return setArmed(true);
              setArmed(false);
              onConfirm();
            }}
          >
            {armed ? armedChildren : children}
          </Button>
        }
      />
      <TooltipPopup>{hint}</TooltipPopup>
    </Tooltip>
  );
}
