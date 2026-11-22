"use client";

import { useEffect, useRef, useState } from "react";
import type { Id } from "@convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { PrinterIcon } from "hugeicons-react";
import { TemplatePickerDialog } from "./template-picker-dialog";
import { resolveTemplates } from "@/lib/block-templates";
import { useDocumentTemplates } from "@/hooks/use-document-templates";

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

const KIND_TO_TEMPLATE: Record<string, "orden" | "cotizacion" | "venta" | "etiqueta" | "ticket" | "custom"> = {
  orden: "orden",
  cotizacion: "cotizacion",
  venta: "venta",
  compra: "venta",
  etiqueta: "etiqueta",
  ticket: "ticket",
};

export function PrintTemplateButton({
  kind,
  id,
  orgId,
  label = "Imprimir",
  variant = "secondary",
  iconOnly = false,
  alsoKinds = [],
}: {
  kind: "orden" | "cotizacion" | "venta" | "compra" | "etiqueta" | "ticket";
  id: string;
  orgId: string;
  label?: string;
  variant?: "outline" | "ghost" | "default" | "secondary";
  /** Solo el ícono (el texto queda como nombre accesible), para pies de panel con poco espacio. */
  iconOnly?: boolean;
  /** Otros tipos de documento que se ofrecen en el mismo selector (p. ej. la venta también como ticket). */
  alsoKinds?: Array<"ticket">;
}) {
  const { templates: savedTemplates } = useDocumentTemplates(orgId ? (orgId as Id<"organizations">) : null);
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const allTemplates = resolveTemplates(savedTemplates);
  const templateKind = KIND_TO_TEMPLATE[kind] ?? "custom";
  // Filter templates matching this kind (fall back to all if none match)
  const matchingTemplates = allTemplates.filter((t) => t.kind === templateKind || (alsoKinds as string[]).includes(t.kind));
  const templates = matchingTemplates.length > 0 ? matchingTemplates : allTemplates;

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

  return (
    <>
      {printing && <PrintingOverlay onDismiss={() => setPrinting(false)} />}
      {iconOnly ? (
        <Button variant={variant} size="icon" aria-label={label} title={label} className="text-muted-foreground" onClick={() => setOpen(true)}>
          <PrinterIcon className="size-4" />
        </Button>
      ) : (
        <Button variant={variant} className="w-full" onClick={() => setOpen(true)}>
          <PrinterIcon className="mr-2 h-4 w-4" /> {label}
        </Button>
      )}
      <TemplatePickerDialog
        open={open}
        onOpenChange={setOpen}
        templates={templates}
        onSelect={(template) => {
          setOpen(false);
          setPrinting(true);
          // Una plantilla de ticket se imprime con el contexto de ticket aunque el botón sea de otro documento
          const printKind = (alsoKinds as string[]).includes(template.kind) ? template.kind : kind;
          printInFrame(`/documentos/imprimir?kind=${printKind}&id=${id}&templateId=${template.id}`);
        }}
      />
    </>
  );
}
