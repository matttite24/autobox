"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOrg } from "@/components/providers/org-provider";
import { cn } from "@/lib/utils";

/** Pestañas de un módulo (Caja, Bancos). Las de gestión solo se muestran a quien puede abrirlas. */
export function ModuleTabs({ tabs }: { tabs: { href: string; label: string; managerOnly?: boolean }[] }) {
  const pathname = usePathname();
  const { isManager } = useOrg();
  const visible = tabs.filter((tab) => isManager || !tab.managerOnly);
  if (visible.length < 2) return null;
  return (
    <nav data-tour="secciones" aria-label="Secciones" className="flex shrink-0 gap-1 border-b px-4 sm:px-6">
      {visible.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={pathname === tab.href ? "page" : undefined}
          className={cn("-mb-px border-b-2 px-3 py-2 text-sm font-medium", pathname === tab.href ? "border-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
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
