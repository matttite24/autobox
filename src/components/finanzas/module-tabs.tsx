"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOrg } from "@/components/providers/org-provider";
import { cn } from "@/lib/utils";

/**
 * Pestañas de un módulo (Caja, Bancos). Las de gestión solo se muestran a quien puede abrirlas.
 * `children` es la acción de la pantalla, al final de la fila; se muestra aunque no haya pestañas que elegir.
 */
export function ModuleTabs({ tabs, children }: { tabs: { href: string; label: string; managerOnly?: boolean }[]; children?: React.ReactNode }) {
  const pathname = usePathname();
  const { isManager } = useOrg();
  const visible = tabs.filter((tab) => isManager || !tab.managerOnly);
  if (visible.length < 2 && !children) return null;
  return (
    <div className="flex shrink-0 items-center gap-2 border-b px-4 sm:px-6">
      {visible.length > 1 && (
        <nav data-tour="secciones" aria-label="Secciones" className="-mb-px flex min-w-0 gap-1">
          {visible.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={pathname === tab.href ? "page" : undefined}
              className={cn("border-b-2 px-3 py-3 text-sm font-medium", pathname === tab.href ? "border-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      )}
      {children ? <div className="ml-auto flex shrink-0 items-center gap-2 py-1.5">{children}</div> : null}
    </div>
  );
}

export const CASH_TABS = [
  { href: "/caja", label: "Caja de hoy" },
  { href: "/caja/cierres", label: "Cierres", managerOnly: true },
];

export const BANK_TABS = [
  { href: "/bancos", label: "Movimientos" },
  { href: "/bancos/conciliacion", label: "Conciliación", managerOnly: true },
];
