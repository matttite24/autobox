"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { MobileNav } from "@/components/mobile-nav";
import { NotificationsButton } from "@/components/notifications/notifications-button";
import { OrgSwitcher } from "@/components/org-switcher";
import { Skeleton } from "@/components/ui/skeleton";

const TopbarCtx = createContext<{ slot: HTMLElement | null }>({ slot: null });

/** El título, la búsqueda y las acciones de cada pantalla (`AppHeader`) se pintan en la barra superior del shell. */
export function useTopbar() {
  return useContext(TopbarCtx);
}

/**
 * Marco de la app: barra superior fija de lado a lado (icono, taller, título, búsqueda y acciones); debajo, el menú
 * lateral y el panel de la pantalla. Comprimir el menú solo lo afecta a él: la barra no se mueve.
 * La barra está siempre, también mientras carga: si apareciera con la pantalla, todo saltaría al entrar en cada módulo.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  return (
    <TopbarCtx.Provider value={{ slot }}>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-20 flex h-(--topbar-height) shrink-0 items-center gap-2 bg-sidebar px-4 max-md:border-b md:gap-0 md:pl-0 md:pr-6 print:hidden">
          {/* Como mínimo, el ancho del menú abierto: el título empieza donde empieza el panel. Un nombre largo lo ensancha */}
          <div className="flex shrink-0 items-center justify-between gap-1 max-md:-ml-1.5 md:min-w-(--sidebar-width) md:pl-4 md:pr-2">
            <OrgSwitcher />
            <SidebarTrigger className="hidden shrink-0 text-muted-foreground md:inline-flex" />
          </div>
          <div ref={setSlot} className="peer flex min-w-0 flex-1 items-center gap-2 empty:hidden md:pl-4" />
          <Skeleton className="hidden h-5 w-32 peer-empty:block md:ml-4" />
          <div className="ml-auto shrink-0">
            <NotificationsButton />
          </div>
        </div>
        <div className="flex min-h-0 min-w-0 flex-1">
          <AppSidebar />
          <div className="flex min-w-0 flex-1 flex-col max-md:pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:h-[calc(100svh-var(--topbar-height))] print:!pb-0 print:!m-0 print:!h-auto">
            <SidebarInset className="md:rounded-ss-xl md:border md:border-e-0 md:border-b-0 md:shadow-sm/5 min-h-0 flex-1 overflow-y-auto overflow-x-hidden print:!m-0 print:!h-auto print:!overflow-visible print:!rounded-none print:!border-0 print:!shadow-none">
              {children}
            </SidebarInset>
            <MobileNav />
          </div>
        </div>
      </div>
    </TopbarCtx.Provider>
  );
}
