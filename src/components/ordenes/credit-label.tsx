"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { creditDay, isOverdue, type Credit } from "@convex/lib/credit";

/** "Crédito · hasta dd/mm/aaaa", en rojo cuando ya venció. Solo mientras queda saldo. */
export function CreditLabel({ credit, className }: { credit: Credit; className?: string }) {
  const [now] = useState(() => Date.now());
  const overdue = isOverdue(credit, now);
  return (
    <span className={cn("text-xs font-medium", overdue ? "text-destructive-foreground" : "text-warning-foreground", className)}>
      {overdue ? "Crédito vencido" : "Crédito"} · {overdue ? "" : "hasta "}{creditDay(credit.dueDate)}
    </span>
  );
}
