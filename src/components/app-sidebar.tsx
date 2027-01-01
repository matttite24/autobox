"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "convex-helpers/react/cache";
import { api } from "@convex/_generated/api";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipTrigger,
  TooltipPopup,
  TooltipProvider,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { BriefcaseIcon, CalendarIcon, CircleUserIcon, ClipboardListIcon, HomeIcon, KanbanIcon, MonitorIcon, MoonIcon, PackageIcon, ReceiptIcon, SettingsIcon, ShoppingCartPlusIcon, SunIcon, UsersIcon, WalletIcon, type IconComponent, BankIcon, BanknoteDownIcon, UserCoinIcon } from "@/components/icons";
import Link from "next/link";
import { NEW_SHORTCUT_EVENT } from "@/lib/shortcuts";
import { useOrg } from "@/components/providers/org-provider";
import { useTheme } from "@/components/theme-provider";
import { flushSync } from "react-dom";
import { useAssetConfig } from "@/hooks/use-asset-config";

const NAV_ICONS: Record<string, IconComponent> = {
  "/inicio": HomeIcon,
  "/ordenes": KanbanIcon,
  "/ordenes/historial": ClipboardListIcon,
  "/citas": CalendarIcon,
  "/servicios": BriefcaseIcon,
  "/ventas": ReceiptIcon,
  "/compras": ShoppingCartPlusIcon,
  "/inventario": PackageIcon,
  "/clientes": UsersIcon,
  "/caja": WalletIcon,
  "/bancos": BankIcon,
  "/gastos": BanknoteDownIcon,
  "/nomina": UserCoinIcon,
  "/ajustes": SettingsIcon,
};


/**
 * Misma geometría con el sidebar expandido o colapsado: el icono siempre está a 12px del borde del botón.
 * Colapsar solo reduce el ancho del sidebar (que recorta las etiquetas) y desvanece el texto; nada se recentra.
 * `w-0 min-w-full`: el botón llena su contenedor pero no aporta ancho intrínseco; si no, el contenido (icono + hueco
 * + etiqueta vacía = 56px) ensancha el ScrollArea del sidebar y el fondo activo queda recortado.
 */
function getButtonClass(isActive: boolean) {
  return cn(
    "w-0 min-w-full flex items-center rounded-lg transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring select-none h-8 px-3 py-1.5 gap-2 text-[14px] font-medium",
    isActive
      ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
      : "text-sidebar-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent/50",
  );
}

export function AppSidebar() {
  const pathname = usePathname();
  if (pathname === "/login") return null;

  return <AppSidebarContent pathname={pathname} />;
}

function AppSidebarContent({ pathname }: { pathname: string }) {
  const router = useRouter();
  const { state: sidebarState } = useSidebar();
  const isCollapsed = sidebarState === "collapsed";

  const config = useAssetConfig();
  const { orgId: activeOrgId, isManager } = useOrg();
  const org = useQuery(api.organizations.current, activeOrgId ? { orgId: activeOrgId } : "skip");
  const currentUser = useQuery(api.users.currentUser, {});
  const openCashSession = useQuery(
    api.finances.getOpenCashSession,
    org?._id ? { orgId: org._id } : "skip",
  );

  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  const toggleTheme = (e: React.MouseEvent) => {
    e.preventDefault();
    const next =
      theme === "system" ? "light" : theme === "light" ? "dark" : "system";
    if (!document.startViewTransition) { setTheme(next); return; }
    document.startViewTransition(() => { flushSync(() => setTheme(next)); });
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) return;
      if (e.key.toLowerCase() !== "n") return;
      const routes: Record<string, string> = {
        "/ordenes": "/ordenes?new=1",
        "/ordenes/historial": "/ordenes/historial?new=1",
        "/ordenes/cotizaciones": "/ordenes/cotizaciones?new=cotizacion",
        "/clientes": "/clientes?new=1",
        "/vehiculos": "/vehiculos?new=1",
        "/compras": "/compras?new=1",
        "/ventas": "/ventas?new=1",
        "/servicios": "/servicios?new=1",
        "/inventario": "/inventario?new=1",
        "/caja": "/caja?new=1",
        "/bancos": "/bancos",
        "/gastos": "/gastos",
        "/nomina": "/nomina?new=1",
        "/citas": "/citas",
      };
      const target = routes[pathname];
      if (!target) return;
      e.preventDefault();
      window.dispatchEvent(new CustomEvent(NEW_SHORTCUT_EVENT, { detail: { pathname } }));
      router.push(`${target}${target.includes("?") ? "&" : "?"}ts=${Date.now()}`);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pathname, router]);


  const renderButton = (
    content: React.ReactNode,
    tooltipText: string,
    isActive: boolean,
    onClick?: React.MouseEventHandler<HTMLButtonElement | HTMLAnchorElement>,
    href?: string
  ) => {
    const className = getButtonClass(isActive);
    const element = href ? (
      <Link href={href} prefetch className={className} aria-current={isActive ? "page" : undefined} onClick={onClick as React.MouseEventHandler<HTMLAnchorElement>}>
        {content}
      </Link>
    ) : (
      <button type="button" className={className} onClick={onClick as React.MouseEventHandler<HTMLButtonElement>}>
        {content}
      </button>
    );

    return (
      <Tooltip>
        <TooltipTrigger render={element} />
        <TooltipPopup align="center" side="right" sideOffset={8} hidden={!isCollapsed}>
          {tooltipText}
        </TooltipPopup>
      </Tooltip>
    );
  };

  /** Enlace simple del menú: ícono animado si existe, o el ícono de activo configurable con su movimiento ligero. */
  const renderLink = (url: string, title: string, active: boolean, iconClass?: string) => {
    const Icon = NAV_ICONS[url];
    return (
      <SidebarMenuItem>
        {renderButton(
          <>
            {Icon ? (
              <Icon size={18} fill={active ? "filled" : "outlined"} className={cn("m-px shrink-0", iconClass)} />
            ) : (
              <config.AssetIcon size={18} fill={active ? "filled" : "outlined"} className="m-px shrink-0" />
            )}
            <span className="transition-[max-width,opacity] duration-200 ease-out group-data-[collapsible=icon]:duration-100 whitespace-nowrap overflow-hidden max-w-40 group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:opacity-0">
              {title}
            </span>
          </>,
          title,
          active,
          undefined,
          url,
        )}
      </SidebarMenuItem>
    );
  };

  /** Título de grupo. Con el menú colapsado queda una línea divisoria en el mismo alto, así los iconos no saltan. */
  const renderSection = (title: string) => (
    <li role="presentation" className="relative flex h-7 w-0 min-w-full items-end px-3 pb-1 after:absolute after:inset-x-2 after:top-1/2 after:h-px after:bg-sidebar-border after:opacity-0 after:transition-opacity after:duration-200 group-data-[collapsible=icon]:not-first:after:opacity-100">
      <span className="overflow-hidden whitespace-nowrap text-2xs font-semibold uppercase tracking-wide text-muted-foreground transition-opacity duration-200 group-data-[collapsible=icon]:opacity-0">
        {title}
      </span>
    </li>
  );

  return (
    <TooltipProvider delay={0}>
    <Sidebar collapsible="icon" variant="inset" className="pt-0">

      {/* ── Navegación ── */}
      <SidebarContent className="gap-0">
        <nav aria-label="Navegación principal" className="contents">
        <SidebarGroup className="py-1">
          <SidebarGroupContent>
            <SidebarMenu>

              {renderSection("Taller")}
              {renderLink("/inicio", "Inicio", pathname === "/inicio")}
              {renderLink("/ordenes", "Tablero", pathname === "/ordenes")}
              {renderLink("/ordenes/historial", "Órdenes", pathname === "/ordenes/historial" || pathname === "/ordenes/cotizaciones")}
              {renderLink("/ventas", "Ventas", pathname === "/ventas")}
              {renderLink("/citas", "Citas", pathname === "/citas")}

              {renderSection("Directorio")}
              {renderLink("/vehiculos", config.assetLabelPlural, pathname === "/vehiculos")}
              {renderLink("/clientes", "Personas", pathname === "/clientes")}

              {renderSection("Inventario")}
              {renderLink("/inventario", "Almacén", pathname.startsWith("/inventario"))}
              {renderLink("/compras", "Compras", pathname === "/compras")}
              {renderLink("/servicios", "Servicios", pathname === "/servicios")}

              {renderSection("Finanzas")}
              {renderLink("/caja", "Caja diaria", pathname.startsWith("/caja"), openCashSession ? "text-success-foreground" : "")}
              {renderLink("/bancos", "Bancos", pathname.startsWith("/bancos"))}
              {renderLink("/gastos", "Gastos", pathname === "/gastos")}
              {isManager && renderLink("/nomina", "Nómina", pathname === "/nomina")}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Ajustes queda al fondo, separado del trabajo diario */}
        <SidebarGroup className="mt-auto py-1">
          <SidebarGroupContent>
            <SidebarMenu>
              {renderLink("/ajustes", "Ajustes", pathname === "/ajustes")}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        </nav>
      </SidebarContent>

      {/* ── Footer ── */}
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            {renderButton(
              <>
                <div className="relative flex size-5 shrink-0 items-center justify-center">
                  <SunIcon size={18} className={cn("absolute transition-all duration-200", mounted && theme === "light" ? "scale-100 rotate-0" : "scale-0 -rotate-90")} />
                  <MoonIcon size={18} className={cn("absolute transition-all duration-200", mounted && theme === "dark" ? "scale-100 rotate-0" : "scale-0 rotate-90")} />
                  <MonitorIcon size={18} className={cn("absolute transition-all duration-200", !mounted || theme === "system" ? "scale-100 rotate-0" : "scale-0 rotate-90")} />
                </div>
                <span className="capitalize transition-[max-width,opacity] duration-200 ease-out group-data-[collapsible=icon]:duration-100 whitespace-nowrap overflow-hidden max-w-40 group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:opacity-0">
                  Modo{" "}{mounted ? (theme === "system" ? "sistema" : theme === "dark" ? "oscuro" : "claro") : "sistema"}
                </span>
              </>,
              "Alternar tema",
              false,
              toggleTheme
            )}
          </SidebarMenuItem>

          <SidebarMenuItem>
            {renderButton(
              <>
                <CircleUserIcon size={18} className="m-px shrink-0" />
                <span className="truncate text-sm font-medium transition-[max-width,opacity] duration-200 ease-out group-data-[collapsible=icon]:duration-100 whitespace-nowrap overflow-hidden max-w-40 group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:opacity-0">
                  {/* Solo el nombre: si la cuenta guardó el correo como nombre, se corta antes de la arroba */}
                  {(currentUser?.name || currentUser?.email || "Usuario").split("@")[0]}
                </span>
              </>,
              currentUser?.name?.split("@")[0] ?? "Perfil",
              false,
              undefined,
              "/ajustes?section=perfil"
            )}
          </SidebarMenuItem>

        </SidebarMenu>
      </SidebarFooter>

    </Sidebar>
    </TooltipProvider>
  );
}
