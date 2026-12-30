import type { Metadata } from "next";

import { HOME_TOUR } from "@/lib/tours";
import { AppHeader } from "@/components/app-header";
import { TodayAppointments } from "@/components/citas/today-appointments";
import { DailyCashWidget } from "@/components/finanzas/daily-cash-widget";
import { RevenueChartWidget } from "@/components/reports/revenue-chart-widget";
import { OnboardingChecklist } from "@/components/onboarding/onboarding-checklist";
import { GreetingMessage } from "./greeting";
import { QuickActions } from "./quick-actions";
import { StatusBadges } from "./status-badges";

export const metadata: Metadata = {
  title: "Inicio - Autobox",
  description: "Panel de inicio del sistema",
};

export default function InicioPage() {
  return (
    // El contenedor del layout ya es el <main>: aquí solo se organiza el contenido
    <div className="flex h-full min-w-0 flex-col">
      <AppHeader tour={HOME_TOUR} title="Inicio" mobileTitle="Inicio" stacked />

      <div className="flex-1 overflow-y-auto">
        <div data-tour="inicio-resumen" className="mx-auto w-full max-w-5xl space-y-8 px-6 py-8">
          <section className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-3">
              <h1>
                <GreetingMessage />
              </h1>
              <StatusBadges />
            </div>
            <QuickActions />
          </section>

          <OnboardingChecklist />

          <TodayAppointments />

          <div className="grid items-stretch gap-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <DailyCashWidget />
            <RevenueChartWidget />
          </div>
        </div>
      </div>
    </div>
  );
}
