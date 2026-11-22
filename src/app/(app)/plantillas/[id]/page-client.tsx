"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams, useRouter } from "next/navigation";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import {
  type BlockTemplate,
  type TemplateKind,
  KIND_LABELS,
  defaultBlocksForKind,
  templateFromDoc,
} from "@/lib/block-templates";
import { TemplateEditor } from "@/components/plantillas/block-editor";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import {
  AlertDialog,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "@/components/ui/alert-dialog";
import { ArrowLeft01Icon } from "hugeicons-react";
import { cn } from "@/lib/utils";

function TemplateEditorPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const stored = useQuery(api.templates.getById, { id: params.id });
  const updateTemplate = useMutation(api.templates.update);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);

  const [template, setTemplate] = useState<BlockTemplate | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);

  // Sincroniza el estado local con el documento cargado (patrón de ajuste en render)
  if (stored && loadedId !== stored._id) {
    setLoadedId(stored._id);
    setTemplate(templateFromDoc(stored));
    setDirty(false);
  }

  // Aviso del navegador al cerrar/recargar con cambios sin guardar
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const handleChange = (next: BlockTemplate) => {
    setTemplate(next);
    setDirty(true);
  };

  const handleSave = async () => {
    if (!template) return;
    setSaving(true);
    try {
      await updateTemplate({
        id: template.id as Id<"document_templates">,
        name: template.name,
        kind: template.kind,
        blocks: JSON.stringify(template.blocks),
      });
      setDirty(false);
      toastManager.add({ type: "success", title: "Guardado", description: "La plantilla se actualizó." });
    } catch (err) {
      console.error(err);
      toastManager.add({ type: "error", title: "Error", description: "No se pudo guardar." });
    } finally {
      setSaving(false);
    }
  };

  const goBack = () => {
    if (dirty) setLeaveConfirmOpen(true);
    else router.push("/plantillas");
  };

  const isLoading = stored === undefined;

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        Cargando plantilla...
      </div>
    );
  }

  if (stored === null) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-muted-foreground">
        <p className="text-sm">Esta plantilla ya no existe.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => router.push("/plantillas")}>
          Volver a plantillas
        </Button>
      </div>
    );
  }

  if (!template) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="sticky top-0 z-10 flex shrink-0 items-center gap-3 border-b bg-background px-4 py-3 sm:px-6">
        <SidebarTrigger className="md:hidden" />
        <button
          type="button"
          onClick={goBack}
          className="flex shrink-0 items-center gap-1 rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Volver a plantillas"
        >
          <ArrowLeft01Icon className="size-5" />
        </button>
        <Input
          value={template.name}
          onChange={(e) => handleChange({ ...template, name: e.target.value })}
          className="h-8 max-w-xs flex-1 border-none bg-transparent px-1 text-sm font-semibold shadow-none focus-visible:ring-1 sm:text-base"
          placeholder="Nombre de la plantilla"
        />
        <div className="hidden items-center gap-1 rounded-lg border bg-muted/20 px-1 py-1 sm:flex">
          {(["orden", "cotizacion", "venta", "etiqueta", "ticket", "custom"] as TemplateKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => handleChange({ ...template, kind: k, blocks: template.blocks.length === 0 ? defaultBlocksForKind(k) : template.blocks })}
              className={cn(
                "rounded-md px-2.5 py-0.5 text-xs transition-colors",
                template.kind === k ? "bg-primary text-primary-foreground font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
        <Button type="button" size="sm" disabled={saving || !dirty} onClick={handleSave} className="ml-auto shrink-0 sm:ml-0">
          {saving ? "Guardando..." : dirty ? "Guardar" : "Guardado"}
        </Button>
      </header>

      <div className="flex flex-1 min-h-0 flex-col p-4 sm:p-6">
        <TemplateEditor template={template} onChange={handleChange} />
      </div>

      <AlertDialog open={leaveConfirmOpen} onOpenChange={setLeaveConfirmOpen}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>Cambios sin guardar</AlertDialogTitle>
            <AlertDialogDescription>
              Tienes cambios sin guardar en esta plantilla. Si sales ahora se perderán.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost">Seguir editando</Button>} />
            <AlertDialogClose
              render={<Button variant="ghost" className="bg-destructive hover:bg-destructive/90 text-white">Salir sin guardar</Button>}
              onClick={() => router.push("/plantillas")}
            />
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}

export default function TemplateEditorPageClient() {
  return <TemplateEditorPage />;
}
