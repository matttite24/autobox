"use client";

import { Fragment, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipTrigger,
  TooltipPopup,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuPopup,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  UserCircleIcon,
  Moon02Icon,
  Sun01Icon,
  ComputerIcon,
  ArrowDown01Icon,
  Wrench01Icon,
} from "hugeicons-react";
import Link from "next/link";
import { NEW_SHORTCUT_EVENT } from "@/lib/shortcuts";
import { useTheme } from "@/components/theme-provider";
import { flushSync } from "react-dom";
import { NotificationsSheet, useNotificationCount } from "@/components/notifications/notifications-sheet";
import { useAssetConfig } from "@/hooks/use-asset-config";
import { HoverIcon, NudgeIcon } from "@/components/icons/hover-icon";
import { Home01Icon as AnimatedHomeIcon } from "@/components/icons/home-0-1";
import { Task01Icon as AnimatedTaskIcon } from "@/components/icons/task-0-1";
import { Clock01Icon as AnimatedClockIcon } from "@/components/icons/clock-0-1";
import { ReceiptIcon as AnimatedReceiptIcon } from "@/components/icons/receipt";
import { ShoppingCartAdd01Icon as AnimatedCartIcon } from "@/components/icons/shopping-cart-add-0-1";
import { PackageDeliveredIcon as AnimatedPackageIcon } from "@/components/icons/package-delivered";
import { UserGroupIcon as AnimatedUsersIcon } from "@/components/icons/user-group";
import { Wallet01Icon as AnimatedWalletIcon } from "@/components/icons/wallet-0-1";
import { Settings01Icon as AnimatedSettingsIcon } from "@/components/icons/settings-0-1";
import { Briefcase01Icon as AnimatedBriefcaseIcon } from "@/components/icons/briefcase-0-1";

/**
 * Íconos animados del menú (se mueven al pasar el cursor sobre toda la fila). El ícono de activo configurable (auto, moto…) no tiene versión animada en el pack: lleva un
 * movimiento ligero propio (NudgeIcon).
 */
const ANIMATED_NAV_ICONS: Record<string, React.ComponentProps<typeof HoverIcon>["icon"]> = {
  "/inicio": AnimatedHomeIcon,
  "/ordenes": AnimatedTaskIcon,
  "/servicios": AnimatedBriefcaseIcon,
  "/ventas": AnimatedReceiptIcon,
  "/compras": AnimatedCartIcon,
  "/inventario": AnimatedPackageIcon,
  "/clientes": AnimatedUsersIcon,
};


const HISTORIAL_SUB = [
  { title: "Órdenes",      url: "/ordenes/historial" },
  { title: "Cotizaciones", url: "/ordenes/cotizaciones" },
];

const FINANZAS_SUB = [
  { title: "Movimientos", url: "/finanzas" },
  { title: "Nómina",      url: "/nomina" },
];

const SETTINGS_SECTIONS = [
  { title: "Mi Empresa",  url: "/ajustes" },
  { title: "Facturación", url: "/ajustes?section=facturacion" },
  { title: "Inventario",  url: "/ajustes?section=inventario" },
  { title: "Finanzas",    url: "/ajustes?section=finanzas" },
  { title: "Activo",      url: "/ajustes?section=activo" },
  { title: "Plantillas",  url: "/plantillas" },
  { title: "Perfil",      url: "/ajustes?section=perfil" },
];

/**
 * Misma geometría con el sidebar expandido o colapsado: el icono siempre está a 12px del borde del botón.
 * Colapsar solo reduce el ancho del sidebar (que recorta las etiquetas) y desvanece el texto; nada se recentra.
 * `w-0 min-w-full`: el botón llena su contenedor pero no aporta ancho intrínseco; si no, el contenido (icono + hueco
 * + etiqueta vacía = 56px) ensancha el ScrollArea del sidebar y el fondo activo queda recortado.
 */
function getButtonClass(isActive: boolean) {
  return cn(
    "w-0 min-w-full flex items-center rounded-lg transition-colors duration-200 outline-none select-none h-9 px-3 py-2 gap-3 text-[14px] font-medium",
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
  const searchParams = useSearchParams();
  const router = useRouter();
  const { state: sidebarState } = useSidebar();
  const isCollapsed = sidebarState === "collapsed";

  const config = useAssetConfig();
  const org = useQuery(api.organizations.current, {});
  const currentUser = useQuery(api.users.currentUser, {});
  const openCashSession = useQuery(
    api.finances.getOpenCashSession,
    org?._id ? { orgId: org._id } : "skip",
  );

  const currentSection = searchParams.get("section") ?? "general";
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  const isHistorialActive = HISTORIAL_SUB.some((s) => pathname === s.url);
  const isFinanzasActive = FINANZAS_SUB.some((s) => pathname === s.url);
  const isSettingsActive =
    pathname === "/ajustes" || pathname.startsWith("/plantillas");

  const [historialOpen, setHistorialOpen] = useState(isHistorialActive);
  const [finanzasOpen, setFinanzasOpen] = useState(isFinanzasActive);
  const [settingsOpen, setSettingsOpen] = useState(isSettingsActive);
  const [collapsedMenu, setCollapsedMenu] = useState<"historial" | "finanzas" | "ajustes" | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationCount = useNotificationCount(org?._id);

  useEffect(() => { setMounted(true); }, []);

  const toggleTheme = (e: React.MouseEvent) => {
    e.preventDefault();
    const next =
      theme === "system" ? "light" : theme === "light" ? "dark" : "system";
    if (!document.startViewTransition) { setTheme(next); return; }
    document.startViewTransition(() => { flushSync(() => setTheme(next)); });
  };

  const isSettingsSectionActive = (url: string) => {
    if (!url.startsWith("/ajustes")) return pathname === url;
    const u = new URL(url, "http://localhost");
    const target = u.searchParams.get("section") ?? "general";
    return pathname === "/ajustes" && currentSection === target;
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
        "/finanzas": "/finanzas?new=1",
        "/nomina": "/nomina?new=1",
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
      <Link href={href} className={className} onClick={onClick as React.MouseEventHandler<HTMLAnchorElement>}>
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
        <TooltipPopup align="center" side="right" hidden={!isCollapsed}>
          {tooltipText}
        </TooltipPopup>
      </Tooltip>
    );
  };

  /**
   * Ítem con subitems. Es el MISMO botón expandido o colapsado (así sus estilos se animan con el resto del
   * sidebar); colapsado, el clic abre un menú flotante y expandido, despliega los subitems debajo.
   */
  const renderSubmenuItem = ({
    id,
    label,
    active,
    open,
    onToggle,
    icon,
    items,
  }: {
    id: "historial" | "finanzas" | "ajustes";
    label: string;
    active: boolean;
    open: boolean;
    onToggle: () => void;
    icon: React.ReactNode;
    items: { key: string; url: string; title: string; active: boolean; badge: React.ReactNode }[];
  }) => (
    <SidebarMenuItem>
      <DropdownMenu
        open={isCollapsed && collapsedMenu === id}
        onOpenChange={(next) => isCollapsed && setCollapsedMenu(next ? id : null)}
      >
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className={cn(getButtonClass(active), "relative")}
              aria-label={isCollapsed ? label : undefined}
              onClick={() => {
                if (!isCollapsed) onToggle();
              }}
            >
              {icon}
              <span className="max-w-40 overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-200 ease-out group-data-[collapsible=icon]:duration-100 group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:opacity-0">
                {label}
              </span>
              <ArrowDown01Icon
                strokeWidth={1.75}
                // Fuera del flujo (absolute): así no desplaza al icono cuando el botón se centra al colapsar
                className={cn(
                  "absolute right-3 top-1/2 size-4 -translate-y-1/2 transition-all duration-200 ease-linear",
                  open && "rotate-180",
                  "group-data-[collapsible=icon]:opacity-0",
                )}
              />
            </button>
          }
        />
        <DropdownMenuPopup align="start" side="right" sideOffset={14} className="min-w-48 py-1.5">
          <div className="px-3 py-1.5 text-xs font-semibold text-muted-foreground">{label}</div>
          {items.map((item) => (
            <DropdownMenuItem
              key={item.key}
              render={<Link href={item.url} />}
              className={cn(item.active && "bg-accent text-accent-foreground")}
            >
              <span className="flex-1">{item.title}</span>
              {item.badge}
            </DropdownMenuItem>
          ))}
        </DropdownMenuPopup>
      </DropdownMenu>

      {/* Derivado del estado del sidebar: al colapsar desaparece en el mismo render, sin esperar a un efecto */}
      {open && !isCollapsed && (
        <SidebarMenuSub>
          {items.map((item) => (
            <SidebarMenuSubItem key={item.key}>
              <SidebarMenuSubButton render={<Link href={item.url} />} isActive={item.active}>
                <span>{item.title}</span>
                {item.badge && <span className="ml-auto">{item.badge}</span>}
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      )}
    </SidebarMenuItem>
  );

  const divider = <li aria-hidden className="my-1 h-px w-full bg-sidebar-border/60" />;

  /** Enlace simple del menú: ícono animado si existe, o el ícono de activo configurable con su movimiento ligero. */
  const renderLink = (url: string, title: string, active: boolean) => {
    const Animated = ANIMATED_NAV_ICONS[url];
    return (
      <SidebarMenuItem>
        {renderButton(
          <>
            {Animated ? (
              <HoverIcon icon={Animated} />
            ) : (
              <NudgeIcon variant="drive">
                <config.AssetIcon className="size-5 shrink-0" strokeWidth={1.75} />
              </NudgeIcon>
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

  return (
    <Sidebar collapsible="icon" variant="inset">

      {/* ── Logo / Notificaciones ── */}
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => setNotificationsOpen(true)}
                    className={getButtonClass(false)}
                  >
                    <div className="relative flex aspect-square size-5 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
                      <Wrench01Icon className="size-3" strokeWidth={1.75} />
                      {notificationCount > 0 && (
                        <span className="absolute -right-1.5 -top-1.5 flex size-3.5 items-center justify-center rounded-full bg-destructive text-3xs font-bold text-white ring-1 ring-sidebar">
                          {notificationCount > 9 ? "9+" : notificationCount}
                        </span>
                      )}
                    </div>
                    <span className="font-semibold text-[15px] transition-[max-width,opacity] duration-200 ease-out group-data-[collapsible=icon]:duration-100 whitespace-nowrap overflow-hidden max-w-40 group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:opacity-0">
                      Autobox
                    </span>
                  </button>
                }
              />
              <TooltipPopup align="center" side="right" hidden={!isCollapsed}>
                Notificaciones{notificationCount > 0 ? ` (${notificationCount})` : ""}
              </TooltipPopup>
            </Tooltip>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      {org?._id && (
        <NotificationsSheet
          open={notificationsOpen}
          onOpenChange={setNotificationsOpen}
          orgId={org._id}
        />
      )}

      {/* ── Navegación ── */}
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>

              {/* Orden por cómo trabaja el taller: hoy → con quién → qué vendemos → el dinero. Grupos separados por una línea, sin títulos. */}
              {renderLink("/inicio", "Inicio", pathname === "/inicio")}

              {divider}

              {renderLink("/ordenes", "Órdenes", pathname === "/ordenes")}
              {renderSubmenuItem({
                id: "historial",
                label: "Historial",
                active: isHistorialActive,
                open: historialOpen,
                onToggle: () => setHistorialOpen((o) => !o),
                icon: <HoverIcon icon={AnimatedClockIcon} />,
                items: HISTORIAL_SUB.map((sub) => ({ key: sub.title, url: sub.url, title: sub.title, active: pathname === sub.url, badge: null })),
              })}
              {renderLink("/ventas", "Ventas", pathname === "/ventas")}

              {divider}

              {renderLink("/clientes", "Personas", pathname === "/clientes")}
              {renderLink("/vehiculos", config.assetLabelPlural, pathname === "/vehiculos")}

              {divider}

              {renderLink("/inventario", "Almacén", pathname.startsWith("/inventario"))}
              {renderLink("/compras", "Compras", pathname === "/compras")}
              {renderLink("/servicios", "Servicios", pathname === "/servicios")}

              {divider}

              {renderSubmenuItem({
                id: "finanzas",
                label: "Finanzas",
                active: isFinanzasActive,
                open: finanzasOpen,
                onToggle: () => setFinanzasOpen((o) => !o),
                icon: <HoverIcon icon={AnimatedWalletIcon} className={cn("transition-colors", openCashSession ? "text-success-foreground" : "")} />,
                items: FINANZAS_SUB.map((sub) => ({
                  key: sub.title,
                  url: sub.url,
                  title: sub.title,
                  active: pathname === sub.url,
                  badge: sub.title === "Movimientos" && openCashSession ? <span className="size-2 shrink-0 rounded-full bg-success" /> : null,
                })),
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Ajustes: se toca poco, va abajo y separado */}
        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu>
              {divider}
              {renderSubmenuItem({
                id: "ajustes",
                label: "Ajustes",
                active: isSettingsActive,
                open: settingsOpen,
                onToggle: () => {
                  const opening = !settingsOpen;
                  setSettingsOpen(opening);
                  if (opening) router.push("/ajustes");
                },
                icon: <HoverIcon icon={AnimatedSettingsIcon} />,
                items: SETTINGS_SECTIONS.map((item) => ({
                  key: item.title,
                  url: item.url,
                  title: item.title,
                  active: isSettingsSectionActive(item.url),
                  badge: null,
                })),
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      {/* ── Footer ── */}
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            {renderButton(
              <>
                <div className="relative flex size-5 shrink-0 items-center justify-center">
                  <Sun01Icon strokeWidth={1.75} className={cn("absolute size-5 transition-all duration-200", mounted && theme === "light" ? "scale-100 rotate-0" : "scale-0 -rotate-90")} />
                  <Moon02Icon strokeWidth={1.75} className={cn("absolute size-5 transition-all duration-200", mounted && theme === "dark" ? "scale-100 rotate-0" : "scale-0 rotate-90")} />
                  <ComputerIcon strokeWidth={1.75} className={cn("absolute size-5 transition-all duration-200", !mounted || theme === "system" ? "scale-100 rotate-0" : "scale-0 rotate-90")} />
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
                <UserCircleIcon className="size-5 shrink-0" strokeWidth={1.75} />
                <div className="flex min-w-0 flex-col items-start text-left leading-none gap-0.5 transition-[max-width,opacity] duration-200 ease-out group-data-[collapsible=icon]:duration-100 whitespace-nowrap overflow-hidden max-w-40 group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:opacity-0">
                  <span className="truncate text-sm font-medium">{currentUser?.name ?? currentUser?.email?.split("@")[0] ?? "Usuario"}</span>
                  <span className="truncate text-xs text-muted-foreground">{currentUser?.email ?? ""}</span>
                </div>
              </>,
              currentUser?.name ?? "Perfil",
              false,
              undefined,
              "/ajustes?section=perfil"
            )}
          </SidebarMenuItem>

        </SidebarMenu>
      </SidebarFooter>

    </Sidebar>
  );
}
