"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { KanbanIcon, MenuIcon, PackageIcon, UsersIcon } from "@/components/icons";
import { useSidebar } from "@/components/ui/sidebar";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { cn } from "@/lib/utils";

const itemClass = "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 py-2 text-2xs font-medium outline-none focus-visible:bg-muted";

/** Accesos principales en el teléfono; el resto del menú se abre con «Más». */
export function MobileNav() {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const { assetLabelPlural, AssetIcon } = useAssetConfig();
  const links = [
    { href: "/ordenes", label: "Tablero", icon: KanbanIcon },
    { href: "/vehiculos", label: assetLabelPlural, icon: AssetIcon },
    { href: "/clientes", label: "Personas", icon: UsersIcon },
    { href: "/inventario", label: "Almacén", icon: PackageIcon },
  ];
  return (
    <nav aria-label="Accesos principales" className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
      {links.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link key={href} href={href} prefetch aria-current={active ? "page" : undefined} className={cn(itemClass, active ? "text-foreground" : "text-muted-foreground")}>
            <Icon size={20} fill={active ? "filled" : "outlined"} aria-hidden="true" />
            <span className="max-w-full truncate px-1">{label}</span>
          </Link>
        );
      })}
      <button type="button" onClick={() => setOpenMobile(true)} className={cn(itemClass, "text-muted-foreground")}>
        <MenuIcon size={20} aria-hidden="true" />
        Más
      </button>
    </nav>
  );
}
