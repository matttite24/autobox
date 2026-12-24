"use client";

import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { MobileNav } from "@/components/mobile-nav";
import { cn } from "@/lib/utils";

type TopbarContext = { slot: HTMLElement | null; setActive: (active: boolean) => void };
const TopbarCtx = createContext<TopbarContext>({ slot: null, setActive: () => {} });

/** Pantallas con encabezado `stacked`: el título, la búsqueda y las acciones se pintan en la barra superior del shell. */
export function useTopbar() {
  return useContext(TopbarCtx);
}

export function useTopbarActive() {
  const { setActive } = useTopbar();
  useLayoutEffect(() => {
    setActive(true);
    return () => setActive(false);
  }, [setActive]);
}

/**
 * Marco de la app: barra superior sobre el panel redondeado (menú + título + búsqueda + acciones) y el panel debajo.
 * La barra solo aparece cuando la pantalla usa `AppHeader stacked`; en las demás queda el margen delgado de siempre.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(false);

  return (
    <TopbarCtx.Provider value={{ slot, setActive }}>
      <div className="flex min-w-0 flex-1 flex-col max-md:pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:h-svh print:!pb-0 md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ms-2 print:!m-0 print:!h-auto">
        <div className={cn("shrink-0 items-center px-4 print:hidden sm:px-6", active ? "flex h-14 gap-2" : "hidden md:block md:h-2")}>
          {active && <SidebarTrigger className="-ml-1.5 text-muted-foreground" />}
          <div ref={setSlot} className={cn("flex min-w-0 flex-1 items-center gap-2", !active && "hidden")} />
        </div>
        <SidebarInset className="md:rounded-ss-xl md:border md:border-e-0 md:border-b-0 md:shadow-sm/5 min-h-0 flex-1 overflow-y-auto overflow-x-hidden print:!m-0 print:!h-auto print:!overflow-visible print:!rounded-none print:!border-0 print:!shadow-none">
          {children}
        </SidebarInset>
        <MobileNav />
      </div>
    </TopbarCtx.Provider>
  );
}
