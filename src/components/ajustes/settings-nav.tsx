"use client";

import { useEffect, useRef, type ElementType } from "react";
import Link from "next/link";
import { BankIcon, CircleUserIcon, FileTextIcon, HistoryIcon, PackageIcon, PrinterIcon, StoreIcon, UsersIcon } from "@/components/icons";
import { ClaudeLogo } from "@/components/auth/claude-logo";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { cn } from "@/lib/utils";

/** El logo de la marca no tiene versión rellena ni tamaño propio como los iconos del kit. */
const ClaudeIcon = ({ className }: { className?: string }) => <ClaudeLogo className={cn("size-[18px]", className)} />;

/** Secciones de Ajustes. «general» es la que se abre sin `?section=`. */
export function SettingsNav({ section }: { section: string }) {
  const { AssetIcon } = useAssetConfig();
  const activeRef = useRef<HTMLAnchorElement>(null);
  const groups: { title: string; items: { id: string; label: string; icon: ElementType }[] }[] = [
    { title: "Taller", items: [
      { id: "general", label: "Mi Empresa", icon: StoreIcon },
      { id: "facturacion", label: "Facturación", icon: FileTextIcon },
      { id: "activo", label: "Activo", icon: AssetIcon },
      { id: "impresion", label: "Impresión", icon: PrinterIcon },
    ] },
    { title: "Operación", items: [
      { id: "inventario", label: "Inventario", icon: PackageIcon },
      { id: "finanzas", label: "Finanzas", icon: BankIcon },
    ] },
    { title: "Cuenta", items: [
      { id: "equipo", label: "Equipo", icon: UsersIcon },
      { id: "claude", label: "Claude", icon: ClaudeIcon },
      { id: "bitacora", label: "Bitácora", icon: HistoryIcon },
      { id: "perfil", label: "Perfil", icon: CircleUserIcon },
    ] },
  ];

  // En el teléfono es una fila que se desliza: la sección abierta debe quedar a la vista
  useEffect(() => { activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [section]);

  return (
    <nav data-tour="ajustes-menu" aria-label="Secciones de ajustes" className="flex shrink-0 gap-1 overflow-x-auto border-b px-4 py-2 [scrollbar-width:none] md:w-52 md:flex-col md:gap-4 md:overflow-y-auto md:border-b-0 md:border-r md:p-3">
      {groups.map((group) => (
        <div key={group.title} className="flex gap-1 md:flex-col md:gap-0.5">
          <p className="hidden px-3 pb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground md:block">{group.title}</p>
          {group.items.map((item) => {
            const active = section === item.id;
            const Icon = item.icon;
            return (
              <Link
                key={item.id}
                ref={active ? activeRef : undefined}
                href={item.id === "general" ? "/ajustes" : `/ajustes?section=${item.id}`}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )}
              >
                <Icon size={18} fill={active ? "filled" : "outlined"} className="shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
