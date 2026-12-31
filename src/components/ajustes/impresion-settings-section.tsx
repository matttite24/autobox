"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import { CopyIcon } from "@/components/icons";

const PRINTER_STEPS = [
  "Instala el controlador del fabricante de la impresora térmica.",
  "En Configuración → Bluetooth y dispositivos → Impresoras, desactiva «Permitir que Windows administre la impresora predeterminada».",
  "Abre la térmica y pulsa «Establecer como predeterminada».",
  "En sus preferencias de impresión, elige papel de 80 mm y, si existe, «cortar al final del documento».",
];

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
      <p className="text-sm font-medium">{title}</p>
      <div className="space-y-3 text-sm text-muted-foreground">{children}</div>
    </div>
  );
}

/** Guía para imprimir tickets sin el diálogo del navegador (Chrome en modo quiosco, Windows). */
export function ImpresionSettingsSection({ visible }: { visible: boolean }) {
  // La dirección solo se conoce en el navegador; en el servidor queda vacía
  const url = useSyncExternalStore(() => () => {}, () => window.location.origin, () => "");
  if (!visible) return null;

  const target = `"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --kiosk-printing --user-data-dir="C:\\AutoboxTickets" --app=${url}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(target);
      toastManager.add({ type: "success", title: "Copiado" });
    } catch {
      toastManager.add({ type: "error", title: "No se pudo copiar", description: "Selecciona el texto y cópialo manualmente." });
    }
  };

  return (
    <section className="mx-auto w-full max-w-3xl space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Impresión</h2>
        <p className="text-sm text-muted-foreground">Imprimir tickets sin preguntar, en un computador con Windows y Chrome.</p>
      </div>

      <Block title="1. Preparar la impresora">
        <ol className="list-decimal space-y-1.5 pl-5">
          {PRINTER_STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </Block>

      <Block title="2. Crear el acceso directo">
        <p>En el escritorio: clic derecho → Nuevo → Acceso directo. Pega esta línea y ponle el nombre «Autobox Tickets».</p>
        <code className="block select-all break-all rounded-lg border bg-background p-3 font-mono text-xs text-foreground">{target}</code>
        <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={copy}>
          <CopyIcon className="size-4" /> Copiar
        </Button>
      </Block>

      <Block title="3. Probar">
        <p>Abre el acceso directo, inicia sesión e imprime un ticket desde la pestaña «Ingreso» de una orden.</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>En esa ventana todo sale directo por la térmica, también las hojas A4. Para A4 usa tu Chrome de siempre.</li>
          <li>Si sale cortado o con mucho papel en blanco, revisa el tamaño de papel del controlador.</li>
        </ul>
      </Block>
    </section>
  );
}
