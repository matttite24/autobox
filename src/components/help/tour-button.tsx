"use client";

import { useEffect, useRef } from "react";
import type { Driver } from "driver.js";
import "driver.js/dist/driver.css";
import { HelpCircleIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import type { TourStep } from "@/lib/tours";

const selector = (target: string) => `[data-tour="${target}"]`;

/** El primer elemento marcado que se ve en pantalla. */
const visible = (target: string) =>
  Array.from(document.querySelectorAll(selector(target))).find((element) => element.getClientRects().length > 0);

/** Botón «?»: abre el recorrido de la pantalla. Nunca se abre solo y no aparece en el teléfono. */
export function TourButton({ steps, onStart, label = "Ayuda de esta pantalla" }: { steps: TourStep[]; onStart?: () => void; label?: string }) {
  const tour = useRef<Driver | null>(null);
  useEffect(() => () => tour.current?.destroy(), []);

  const start = async () => {
    onStart?.();
    const { driver } = await import("driver.js");
    // Tras `onStart`, esperar a que la pantalla pinte lo que se va a señalar
    requestAnimationFrame(() => {
      const found = steps.flatMap((step) => {
        const element = visible(step.target);
        return element ? [{ element, popover: { title: step.title, description: step.text } }] : [];
      });
      if (!found.length) return;
      // Escape cierra solo el recorrido: se atiende antes que el panel de debajo
      const onEscape = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopImmediatePropagation();
        tour.current?.destroy();
      };
      window.addEventListener("keydown", onEscape, true);
      tour.current = driver({
        onDestroyed: () => window.removeEventListener("keydown", onEscape, true),
        steps: found,
        popoverClass: "autobox-tour",
        showProgress: found.length > 1,
        progressText: "{{current}} de {{total}}",
        nextBtnText: "Siguiente",
        prevBtnText: "Atrás",
        doneBtnText: "Listo",
        overlayOpacity: 0.55,
        stagePadding: 6,
        stageRadius: 10,
        // Señalar no es usar: un toque en lo resaltado no crea ni cambia nada
        disableActiveInteraction: true,
      });
      tour.current.drive();
    });
  };

  return (
    <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground max-md:hidden" aria-label={label} title={label} onClick={() => void start()}>
      <HelpCircleIcon className="size-5" />
    </Button>
  );
}
