"use client";

import { useEffect, useRef, type ComponentType, type ReactNode, type Ref } from "react";
import { cn } from "@/lib/utils";

/** Lo que exponen los íconos animados (AnimateIcons): disparar y detener la animación desde fuera. */
export type AnimatedIconHandle = { startAnimation: () => void; stopAnimation: () => void };

type AnimatedIconComponent = ComponentType<{ size?: number; className?: string; ref?: Ref<AnimatedIconHandle> }>;

/**
 * Ícono animado que reacciona al cursor sobre TODO el botón o enlace que lo contiene (no solo sobre el dibujo):
 * al pasar el cursor o enfocarlo con teclado se anima, y al salir vuelve a su posición. Respeta «reducir movimiento»
 * (el propio ícono no se anima en ese caso). Úsalo solo en controles aislados: no en cada fila de una tabla.
 */
export function HoverIcon({ icon: Icon, size = 20, className }: { icon: AnimatedIconComponent; size?: number; className?: string }) {
  const ref = useRef<AnimatedIconHandle>(null);
  const hostRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const host = hostRef.current?.closest("a, button");
    if (!host) return;
    const start = () => ref.current?.startAnimation();
    const stop = () => ref.current?.stopAnimation();
    host.addEventListener("mouseenter", start);
    host.addEventListener("mouseleave", stop);
    host.addEventListener("focus", start);
    host.addEventListener("blur", stop);
    return () => {
      host.removeEventListener("mouseenter", start);
      host.removeEventListener("mouseleave", stop);
      host.removeEventListener("focus", start);
      host.removeEventListener("blur", stop);
    };
  }, []);

  // Mismo grosor de trazo que el resto de íconos de la interfaz (los animados traen 2)
  return (
    <span ref={hostRef} aria-hidden="true" className={cn("inline-flex shrink-0 [&_svg]:[stroke-width:1.75]", className)}>
      <Icon ref={ref} size={size} />
    </span>
  );
}

/**
 * Movimiento ligero para íconos que no tienen versión animada (el ícono de activo configurable, el de servicios).
 * Mismo disparador que `HoverIcon`: cursor o foco sobre todo el botón. Las animaciones son CSS (ver globals.css).
 * - "drive": avanza un poco y regresa (vehículos).
 */
export function NudgeIcon({ children, variant, className }: { children: ReactNode; variant: "drive"; className?: string }) {
  const hostRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const span = hostRef.current;
    const host = span?.closest("a, button");
    if (!span || !host) return;
    const play = () => {
      // Reinicia la animación aunque se repita el cursor sobre el control
      span.removeAttribute("data-playing");
      void span.offsetWidth;
      span.setAttribute("data-playing", "");
    };
    const end = () => span.removeAttribute("data-playing");
    host.addEventListener("mouseenter", play);
    host.addEventListener("focus", play);
    span.addEventListener("animationend", end);
    return () => {
      host.removeEventListener("mouseenter", play);
      host.removeEventListener("focus", play);
      span.removeEventListener("animationend", end);
    };
  }, []);

  return (
    <span ref={hostRef} aria-hidden="true" data-nudge={variant} className={cn("inline-flex shrink-0", className)}>
      {children}
    </span>
  );
}
