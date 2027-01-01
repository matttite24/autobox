"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { ClipboardListIcon, FilePenIcon, HistoryIcon } from "@/components/icons";
import { Tabs, TabsList, TabsTab } from "@/components/ui/tabs";
import { LegacyOrderList } from "@/components/ordenes/legacy-order-list";
import { OrderHistoryList, type HistoryView } from "@/components/ordenes/order-history-list";

type Section = "ordenes" | "cotizaciones" | "historicas";

const SECTIONS = [
  { value: "ordenes", label: "Órdenes", icon: ClipboardListIcon, href: "/ordenes/historial" },
  { value: "cotizaciones", label: "Cotizaciones", icon: FilePenIcon, href: "/ordenes/cotizaciones" },
  { value: "historicas", label: "Históricas", icon: HistoryIcon, href: "/ordenes/historial?origen=historicas" },
] as const;

/** Elige entre tres listas distintas, no filtra: por eso es un control aparte, a la vista también en el teléfono. */
function SectionTabs({ value }: { value: Section }) {
  const router = useRouter();
  return (
    <Tabs value={value} onValueChange={(next) => router.replace(SECTIONS.find((section) => section.value === next)!.href, { scroll: false })}>
      <TabsList aria-label="Lista de órdenes" className="rounded-full max-md:w-full *:data-[slot=tab-indicator]:rounded-full">
        {SECTIONS.map((section) => (
          <TabsTab key={section.value} value={section.value} className="h-8 rounded-full px-3 sm:h-7">
            <section.icon className="max-sm:hidden" aria-hidden="true" />
            {section.label}
          </TabsTab>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** La pantalla «Órdenes»: las cerradas, las cotizaciones y las del sistema anterior, con la misma vista. */
export function HistorialView({ view = "historial" }: { view?: HistoryView }) {
  const legacy = useSearchParams().get("origen") === "historicas";
  if (view === "cotizaciones") return <OrderHistoryList view="cotizaciones" tabs={<SectionTabs value="cotizaciones" />} />;
  return legacy ? <LegacyOrderList tabs={<SectionTabs value="historicas" />} /> : <OrderHistoryList view="historial" tabs={<SectionTabs value="ordenes" />} />;
}
