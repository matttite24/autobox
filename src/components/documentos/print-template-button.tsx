"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PrinterIcon } from "@/components/icons";
import { DropdownMenu, DropdownMenuItem, DropdownMenuPopup, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const FORMATS = [
  { label: "Hoja A4", query: "" },
  { label: "Ticket 80 mm", query: "&format=ticket" },
  { label: "Ticket 58 mm", query: "&format=ticket&w=58" },
];

export function PrintTemplateButton({
  kind,
  id,
  label = "Imprimir",
  variant = "secondary",
  iconOnly = false,
  compact = false,
}: {
  kind: "orden" | "ingreso" | "cotizacion" | "venta" | "etiqueta" | "caja";
  id: string;
  label?: string;
  variant?: "outline" | "ghost" | "default" | "secondary";
  /** Solo el ícono (el texto queda como nombre accesible), para pies de panel con poco espacio. */
  iconOnly?: boolean;
  /** Del tamaño de los botones del encabezado, sin ocupar todo el ancho. */
  compact?: boolean;
}) {
  const [printing, setPrinting] = useState(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  // Ventas y órdenes se imprimen en hoja o en ticket; el resto tiene un solo formato
  const formats = kind === "venta" || kind === "orden" ? FORMATS : null;

  // La interfaz sigue usable mientras se prepara: solo el botón muestra la carga, hasta que el documento avisa
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    const handleMessage = (e: MessageEvent) => {
      if (e.data?.type === "autobox-print-ready") done();
    };
    window.addEventListener("message", handleMessage);
    // Por si el aviso nunca llega
    const fallback = window.setTimeout(done, 8000);
    return () => {
      window.removeEventListener("message", handleMessage);
      window.clearTimeout(fallback);
    };
  }, [printing]);

  useEffect(() => {
    return () => {
      frameRef.current?.remove();
      frameRef.current = null;
    };
  }, []);

  const printInFrame = (url: string) => {
    frameRef.current?.remove();

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.setAttribute("aria-hidden", "true");
    iframe.src = url;

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) return;
        win.addEventListener("afterprint", () => {
          setTimeout(() => {
            iframe.remove();
            if (frameRef.current === iframe) frameRef.current = null;
          }, 1000);
        }, { once: true });
      } catch {
        // ignore cross-window quirks
      }
    };

    document.body.appendChild(iframe);
    frameRef.current = iframe;
  };

  const print = (query: string) => {
    setPrinting(true);
    printInFrame(`/documentos/imprimir?kind=${kind}&id=${id}${query}`);
  };

  const content = iconOnly ? (
    <PrinterIcon className="size-4" />
  ) : (
    <>
      <PrinterIcon className="mr-2 h-4 w-4" /> {label}
    </>
  );
  const trigger = iconOnly ? (
    <Button variant={variant} size="icon" loading={printing} aria-label={label} title={label} className="text-muted-foreground" />
  ) : (
    <Button variant={variant} loading={printing} className="w-full" />
  );

  return (
    <>
      {formats ? (
        <DropdownMenu>
          <DropdownMenuTrigger render={trigger}>{content}</DropdownMenuTrigger>
          <DropdownMenuPopup>
            {formats.map((format) => (
              <DropdownMenuItem key={format.label} onClick={() => print(format.query)}>
                {format.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuPopup>
        </DropdownMenu>
      ) : (
        <Button
          variant={variant}
          loading={printing}
          size={iconOnly ? "icon" : compact ? "sm" : "default"}
          aria-label={iconOnly ? label : undefined}
          title={iconOnly ? label : undefined}
          className={iconOnly ? "text-muted-foreground" : compact ? undefined : "w-full"}
          onClick={() => print("")}
        >
          {content}
        </Button>
      )}
    </>
  );
}
