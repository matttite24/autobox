"use client";

import { Fragment, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "convex-helpers/react/cache";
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
import { Notification03Icon,
  UserCircleIcon,
  Moon02Icon,
  Sun01Icon,
  ComputerIcon,
  ArrowDown01Icon,
  Settings03Icon,
} from "hugeicons-react";
import Link from "next/link";
import { NEW_SHORTCUT_EVENT } from "@/lib/shortcuts";
import { useOrg } from "@/components/providers/org-provider";
import { CreateOrgDialog } from "@/components/create-org-dialog";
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
  { title: "Cierres de caja", url: "/finanzas/cajas", managerOnly: true },
  { title: "Conciliación", url: "/finanzas/conciliacion", managerOnly: true },
  { title: "Nómina",      url: "/nomina", managerOnly: true },
];

const SETTINGS_SECTIONS = [
  { title: "Mi Empresa",  url: "/ajustes" },
  { title: "Facturación", url: "/ajustes?section=facturacion" },
  { title: "Inventario",  url: "/ajustes?section=inventario" },
  { title: "Finanzas",    url: "/ajustes?section=finanzas" },
  { title: "Activo",      url: "/ajustes?section=activo" },
  { title: "Impresión",   url: "/ajustes?section=impresion" },
  { title: "Equipo",      url: "/ajustes?section=equipo" },
  { title: "Bitácora",    url: "/ajustes?section=bitacora" },
  { title: "Perfil",      url: "/ajustes?section=perfil" },
];

/** Ícono de 18px (alineado con la etiqueta de 14px) en una caja de 20px: el centrado al colapsar no cambia. Trazo 1.5. */
const SIDEBAR_ICON_BOX = "size-5 items-center justify-center [&_svg]:[stroke-width:1.5]";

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
  const searchParams = useSearchParams();
  const router = useRouter();
  const { state: sidebarState } = useSidebar();
  const isCollapsed = sidebarState === "collapsed";

  const config = useAssetConfig();
  const { orgId: activeOrgId, orgs, setOrgId, isManager } = useOrg();
  const [createOrgOpen, setCreateOrgOpen] = useState(false);
  const org = useQuery(api.organizations.current, activeOrgId ? { orgId: activeOrgId } : "skip");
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
    pathname === "/ajustes";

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
              aria-expanded={isCollapsed ? collapsedMenu === id : open}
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
              render={<Link href={item.url} prefetch aria-current={item.active ? "page" : undefined} />}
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
              <SidebarMenuSubButton render={<Link href={item.url} prefetch aria-current={item.active ? "page" : undefined} />} isActive={item.active}>
                <span>{item.title}</span>
                {item.badge && <span className="ml-auto">{item.badge}</span>}
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      )}
    </SidebarMenuItem>
  );

  /** Enlace simple del menú: ícono animado si existe, o el ícono de activo configurable con su movimiento ligero. */
  const renderLink = (url: string, title: string, active: boolean) => {
    const Animated = ANIMATED_NAV_ICONS[url];
    return (
      <SidebarMenuItem>
        {renderButton(
          <>
            {Animated ? (
              <HoverIcon icon={Animated} size={18} className={SIDEBAR_ICON_BOX} />
            ) : (
              <NudgeIcon variant="drive">
                <config.AssetIcon className="m-px size-[18px] shrink-0" strokeWidth={1.5} />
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
      <SidebarHeader className="pt-3 pb-1">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button type="button" className={cn(getButtonClass(false), "relative")} aria-label={`Taller ${org?.name ?? ""}. Cambiar de taller`}>
                    <div className="relative m-px flex aspect-square size-[18px] shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
                      <Settings03Icon className="size-2.5" strokeWidth={1.75} />
                    </div>
                    <span className="min-w-0 flex-1 truncate pr-5 text-left font-semibold text-[14px] transition-[max-width,opacity] duration-200 ease-out group-data-[collapsible=icon]:duration-100 whitespace-nowrap overflow-hidden max-w-40 group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:opacity-0">
                      {org?.name ?? "Autobox"}
                    </span>
                    <ArrowDown01Icon
                      strokeWidth={1.75}
                      className="absolute right-3 top-1/2 size-4 -translate-y-1/2 group-data-[collapsible=icon]:hidden"
                    />
                  </button>
                }
              />
              <DropdownMenuPopup align="start" side={isCollapsed ? "right" : "bottom"} sideOffset={isCollapsed ? 14 : 4} className="min-w-56 py-1.5">
                <div className="px-3 py-1.5 text-xs font-semibold text-muted-foreground">Tus talleres</div>
                {orgs.map((o) => (
                  <DropdownMenuItem
                    key={o._id}
                    onClick={() => setOrgId(o._id)}
                    className={cn(o._id === activeOrgId && "bg-accent text-accent-foreground")}
                  >
                    <span className="flex-1 truncate">{o.name}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onClick={() => setCreateOrgOpen(true)}>
                  <span className="flex-1">+ Crear taller</span>
                </DropdownMenuItem>
              </DropdownMenuPopup>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <CreateOrgDialog open={createOrgOpen} onOpenChange={setCreateOrgOpen} />

      {org?._id && (
        <NotificationsSheet
          open={notificationsOpen}
          onOpenChange={setNotificationsOpen}
          orgId={org._id}
        />
      )}

      {/* ── Navegación ── */}
      <SidebarContent className="gap-0">
        <SidebarGroup className="py-1">
          <SidebarGroupContent>
            <nav aria-label="Navegación principal">
            <SidebarMenu>

              {/* Una sola lista, sin separadores: hoy → con quién → qué vendemos → el dinero → ajustes. */}
              {renderLink("/inicio", "Inicio", pathname === "/inicio")}

              {renderLink("/ordenes", "Tablero", pathname === "/ordenes")}
              {renderSubmenuItem({
                id: "historial",
                label: "Historial",
                active: isHistorialActive,
                open: historialOpen,
                onToggle: () => setHistorialOpen((o) => !o),
                icon: <HoverIcon icon={AnimatedClockIcon} size={18} className={SIDEBAR_ICON_BOX} />,
                items: HISTORIAL_SUB.map((sub) => ({ key: sub.title, url: sub.url, title: sub.title, active: pathname === sub.url, badge: null })),
              })}
              {renderLink("/ventas", "Ventas", pathname === "/ventas")}

              {renderLink("/clientes", "Personas", pathname === "/clientes")}
              {renderLink("/vehiculos", config.assetLabelPlural, pathname === "/vehiculos")}

              {renderLink("/inventario", "Almacén", pathname.startsWith("/inventario"))}
              {renderLink("/compras", "Compras", pathname === "/compras")}
              {renderLink("/servicios", "Servicios", pathname === "/servicios")}

              {renderSubmenuItem({
                id: "finanzas",
                label: "Finanzas",
                active: isFinanzasActive,
                open: finanzasOpen,
                onToggle: () => setFinanzasOpen((o) => !o),
                icon: <HoverIcon icon={AnimatedWalletIcon} size={18} className={cn(SIDEBAR_ICON_BOX, "transition-colors", openCashSession ? "text-success-foreground" : "")} />,
                items: FINANZAS_SUB.filter((sub) => isManager || !sub.managerOnly).map((sub) => ({
                  key: sub.title,
                  url: sub.url,
                  title: sub.title,
                  active: pathname === sub.url,
                  badge: sub.title === "Movimientos" && openCashSession ? <span className="size-2 shrink-0 rounded-full bg-success"><span className="sr-only">Caja abierta</span></span> : null,
                })),
              })}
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
                icon: <HoverIcon icon={AnimatedSettingsIcon} size={18} className={SIDEBAR_ICON_BOX} />,
                items: SETTINGS_SECTIONS.map((item) => ({
                  key: item.title,
                  url: item.url,
                  title: item.title,
                  active: isSettingsSectionActive(item.url),
                  badge: null,
                })),
              })}
            </SidebarMenu>
            </nav>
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
                  <Notification03Icon strokeWidth={1.5} className="size-[18px]" />
                  {notificationCount > 0 && (
                    <span className="absolute -right-1.5 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-none text-white" aria-hidden="true">
                      {notificationCount > 9 ? "9+" : notificationCount}
                    </span>
                  )}
                </div>
                <span className="transition-[max-width,opacity] duration-200 ease-out group-data-[collapsible=icon]:duration-100 whitespace-nowrap overflow-hidden max-w-40 group-data-[collapsible=icon]:max-w-0 group-data-[collapsible=icon]:opacity-0">
                  Notificaciones
                  {notificationCount > 0 && <span className="sr-only">: {notificationCount}</span>}
                </span>
              </>,
              "Notificaciones",
              false,
              () => setNotificationsOpen(true)
            )}
          </SidebarMenuItem>

          <SidebarMenuItem>
            {renderButton(
              <>
                <div className="relative flex size-5 shrink-0 items-center justify-center">
                  <Sun01Icon strokeWidth={1.5} className={cn("absolute size-[18px] transition-all duration-200", mounted && theme === "light" ? "scale-100 rotate-0" : "scale-0 -rotate-90")} />
                  <Moon02Icon strokeWidth={1.5} className={cn("absolute size-[18px] transition-all duration-200", mounted && theme === "dark" ? "scale-100 rotate-0" : "scale-0 rotate-90")} />
                  <ComputerIcon strokeWidth={1.5} className={cn("absolute size-[18px] transition-all duration-200", !mounted || theme === "system" ? "scale-100 rotate-0" : "scale-0 rotate-90")} />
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
                <UserCircleIcon className="m-px size-[18px] shrink-0" strokeWidth={1.5} />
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
  );
}
