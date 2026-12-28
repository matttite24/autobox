"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { CheckIcon } from "@/components/icons";

const EVENT = "autobox:show-vat";

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Qué listas se ven con IVA, cada una por su cuenta. Solo cambia lo que se muestra; se recuerda en el navegador. */
export function useShowVat() {
  const stored = useSyncExternalStore(subscribe, () => localStorage.getItem(EVENT) ?? "", () => "");
  const active = new Set(stored.split(","));
  const toggle = (list: string, next: boolean) => {
    if (next) active.add(list);
    else active.delete(list);
    localStorage.setItem(EVENT, [...active].filter(Boolean).join(","));
    window.dispatchEvent(new Event(EVENT));
  };
  return [(list: string) => active.has(list), toggle] as const;
}

export function VatToggle({ pressed, onPressedChange, className }: { pressed: boolean; onPressedChange: (next: boolean) => void; className?: string }) {
  return (
    <Button type="button" size="xs" variant={pressed ? "default" : "outline"} aria-pressed={pressed} className={className} onClick={() => onPressedChange(!pressed)}>
      {pressed && <CheckIcon />}
      Con IVA
    </Button>
  );
}
