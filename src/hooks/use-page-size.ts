import { useSyncExternalStore } from "react";

const EVENT = "autobox:page-size";

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Cantidad por página elegida por la persona. Se recuerda en el navegador, aparte para cada tamaño de partida. */
export function usePageSize(defaultSize: number) {
  const key = `page-size:${defaultSize}`;
  const size = useSyncExternalStore(subscribe, () => Number(localStorage.getItem(key)) || defaultSize, () => defaultSize);
  const setSize = (next: number) => {
    localStorage.setItem(key, String(next));
    window.dispatchEvent(new Event(EVENT));
  };
  return [size, setSize] as const;
}
