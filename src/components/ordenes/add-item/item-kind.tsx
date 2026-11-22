import { Briefcase01Icon, PackageIcon, PencilEdit01Icon } from "hugeicons-react";
import { cn } from "@/lib/utils";
import type { OrderItem } from "./types";

export type ItemKind = "inventory" | "service" | "manual";

const KINDS = {
  inventory: { Icon: PackageIcon, label: "Inventario" },
  service: { Icon: Briefcase01Icon, label: "Servicio" },
  manual: { Icon: PencilEdit01Icon, label: "Ítem manual" },
} as const;

/** Clasifica una línea del documento: producto de inventario, servicio o ítem manual. */
export function itemKind(item: Pick<OrderItem, "type" | "inventoryId">): ItemKind {
  if (item.inventoryId) return "inventory";
  return item.type === "service" || item.type === "labor" ? "service" : "manual";
}

/** Icono que identifica el tipo de ítem; el nombre del tipo queda como tooltip y para lectores de pantalla. */
export function ItemKindIcon({ kind, className }: { kind: ItemKind; className?: string }) {
  const { Icon, label } = KINDS[kind];
  return (
    <span title={label} role="img" aria-label={label} className={cn("inline-flex shrink-0 text-muted-foreground", className)}>
      <Icon className="size-4" />
    </span>
  );
}
