import { useEffect, useState } from "react";

/**
 * Un panel que se monta ya abierto aparece de golpe: la animación de entrada necesita ver primero el estado cerrado.
 * Este hook retrasa la apertura unos 40 ms tras montar, para que el primer render sea siempre "cerrado".
 * Solo importa en el primer montaje de cada instancia; después `open` pasa tal cual.
 */
export function useDeferredOpen(open: boolean | undefined) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!open || ready) return;
    // Un par de fotogramas: suficiente para que el navegador pinte el estado cerrado antes de abrir.
    // Se usa un temporizador (y no requestAnimationFrame) para que también funcione en pestañas en segundo plano.
    const timer = window.setTimeout(() => setReady(true), 40);
    return () => window.clearTimeout(timer);
  }, [open, ready]);

  return open === undefined ? undefined : open && ready;
}
