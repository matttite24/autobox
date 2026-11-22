"use client";

import { useState } from "react";
import { type TemplateKind, KIND_LABELS } from "@/lib/block-templates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogPopup, DialogHeader, DialogTitle, DialogPanel, DialogFooter, DialogClose } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const KIND_HINTS: Record<TemplateKind, string> = {
  orden: "Plantilla para documentos de orden de trabajo.",
  cotizacion: "Proforma / cotización sin pagos.",
  venta: "Plantilla para documentos de venta.",
  etiqueta: "Etiqueta de producto para inventario.",
  ticket: "Formato para impresora térmica de 80mm.",
  custom: "Sin bloques por defecto.",
};

export function NewTemplateDialog({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, kind: TemplateKind) => void;
}) {
  const [name, setName] = useState("Plantilla nueva");
  const [kind, setKind] = useState<TemplateKind>("orden");

  const handleCreate = () => {
    onCreate(name.trim() || "Plantilla nueva", kind);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>Nueva plantilla</DialogTitle>
        </DialogHeader>
        <DialogPanel className="space-y-5">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Nombre</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-10" autoFocus />
          </div>
          <div className="space-y-2">
            <Label className="text-xs text-muted-foreground">Tipo</Label>
            <div className="grid grid-cols-2 gap-2">
              {(["orden", "cotizacion", "venta", "etiqueta", "ticket", "custom"] as TemplateKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition-colors",
                    kind === k ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-muted-foreground/40",
                  )}
                >
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{KIND_HINTS[kind]}</p>
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancelar</DialogClose>
          <Button type="button" onClick={handleCreate}>Crear plantilla</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
