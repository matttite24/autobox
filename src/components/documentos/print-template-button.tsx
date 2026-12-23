"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PrinterIcon } from "hugeicons-react";
import { DropdownMenu, DropdownMenuItem, DropdownMenuPopup, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

function PrintingOverlay({ onDismiss }: { onDismiss: () => void }) {
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (e.data?.type === "autobox-print-ready") onDismiss();
    };
    window.addEventListener("message", handleMessage);
    // Fallback: dismiss after 8s in case postMessage doesn't fire
    const fallback = window.setTimeout(onDismiss, 8000);
    return () => {
      window.removeEventListener("message", handleMessage);
      window.clearTimeout(fallback);
    };
  }, [onDismiss]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="flex flex-col items-center gap-3 rounded-xl bg-popover px-8 py-6 shadow-2xl">
        <div className="size-8 animate-spin rounded-full border-2 border-border border-t-foreground" />
        <p className="text-sm font-medium text-foreground">Preparando documento...</p>
      </div>
    </div>
  );
}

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
}: {
  kind: "orden" | "cotizacion" | "venta" | "etiqueta" | "caja";
  id: string;
  label?: string;
  variant?: "outline" | "ghost" | "default" | "secondary";
  /** Solo el ícono (el texto queda como nombre accesible), para pies de panel con poco espacio. */
  iconOnly?: boolean;
}) {
  const [printing, setPrinting] = useState(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  // Ventas y órdenes se imprimen en hoja o en ticket; cotización y etiqueta tienen un solo formato
  const formats = kind === "venta" || kind === "orden" ? FORMATS : null;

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
    <Button variant={variant} size="icon" aria-label={label} title={label} className="text-muted-foreground" />
  ) : (
    <Button variant={variant} className="w-full" />
  );

  return (
    <>
      {printing && <PrintingOverlay onDismiss={() => setPrinting(false)} />}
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
          size={iconOnly ? "icon" : "default"}
          aria-label={iconOnly ? label : undefined}
          title={iconOnly ? label : undefined}
          className={iconOnly ? "text-muted-foreground" : "w-full"}
          onClick={() => print("")}
        >
          {content}
        </Button>
      )}
    </>
  );
}
