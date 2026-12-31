"use client";

import { Fragment } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ChevronRightIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

const STEPS = ["Productos", "Revisar", "Completar"] as const;

/**
 * Los pasos de una compra en borrador: productos → revisar → completar. El actual va resaltado; los demás son
 * botones. «Completar» solo se puede pulsar desde la revisión, y abre la elección de cargar o cargar y pagar.
 */
export function PurchaseSteps({ purchaseId, current, disabled, onComplete }: { purchaseId: string; current: 1 | 2; disabled?: boolean; onComplete?: () => void }) {
  return (
    <nav data-tour="pasos" aria-label="Pasos de la compra" className="flex items-center sm:gap-1">
      {STEPS.map((label, index) => {
        const step = index + 1;
        const active = step === current;
        const next = step === current + 1;
        const off = !active && (step === 3 ? !onComplete || Boolean(disabled) : step === 2 && Boolean(disabled));
        const href = active || off || step === 3 ? undefined : step === 1 ? `/compras/${purchaseId}` : `/compras/${purchaseId}/cargar`;
        return (
          <Fragment key={label}>
            {index > 0 && <ChevronRightIcon aria-hidden className="hidden size-4 shrink-0 text-muted-foreground sm:block" />}
            <Button
              type="button"
              size="sm"
              variant={next ? "success" : active ? "secondary" : "ghost"}
              className="gap-1.5 px-2"
              aria-current={active ? "step" : undefined}
              disabled={off}
              onClick={step === 3 ? onComplete : undefined}
              render={href ? <Link href={href} /> : undefined}
            >
              <span className={cn("tabular-nums", active && "font-bold")}>{step}.</span>
              {/* En el teléfono solo se nombra el paso siguiente: es el botón que hay que pulsar */}
              <span className={cn(!next && "sr-only sm:not-sr-only")}>{label}</span>
            </Button>
          </Fragment>
        );
      })}
    </nav>
  );
}
