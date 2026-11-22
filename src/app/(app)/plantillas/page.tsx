"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import { Id } from "@convex/_generated/dataModel";
import { useOrg } from "@/components/providers/org-provider";
import { type BlockTemplate, type TemplateKind, KIND_LABELS, defaultBlocksForKind } from "@/lib/block-templates";
import { useDocumentTemplates } from "@/hooks/use-document-templates";
import { NewTemplateDialog } from "@/components/plantillas/new-template-dialog";
import { AppHeader } from "@/components/app-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
import { PlusSignIcon, Layout01Icon, Copy01Icon, Delete01Icon } from "hugeicons-react";

export default function PlantillasPage() {
  const router = useRouter();
  const { orgId } = useOrg();
  const { templates, isLoading } = useDocumentTemplates(orgId);
  const createTemplate = useMutation(api.templates.create);
  const duplicateTemplate = useMutation(api.templates.duplicate);
  const removeTemplate = useMutation(api.templates.remove);
  const [newTplOpen, setNewTplOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BlockTemplate | null>(null);

  const handleCreate = async (name: string, kind: TemplateKind) => {
    if (!orgId) return;
    try {
      const id = await createTemplate({
        orgId,
        name,
        kind,
        blocks: JSON.stringify(defaultBlocksForKind(kind)),
      });
      router.push(`/plantillas/${id}`);
    } catch (err) {
      console.error(err);
      toastManager.add({ type: "error", title: "Error", description: "No se pudo crear la plantilla." });
    }
  };

  const handleDuplicate = async (tpl: BlockTemplate) => {
    setBusyId(tpl.id);
    try {
      await duplicateTemplate({ id: tpl.id as Id<"document_templates"> });
      toastManager.add({ type: "success", title: "Duplicada", description: `Se creó "${tpl.name} (copia)".` });
    } catch (err) {
      console.error(err);
      toastManager.add({ type: "error", title: "Error", description: "No se pudo duplicar la plantilla." });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (tpl: BlockTemplate) => {
    setBusyId(tpl.id);
    try {
      await removeTemplate({ id: tpl.id as Id<"document_templates"> });
      toastManager.add({ type: "success", title: "Eliminada", description: `Se eliminó "${tpl.name}".` });
    } catch (err) {
      console.error(err);
      toastManager.add({ type: "error", title: "Error", description: "No se pudo eliminar la plantilla." });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex h-[100dvh] w-full min-w-0 flex-col overflow-hidden">
      <AppHeader title="Plantillas" mobileTitle="Plantillas">
        <Button size="sm" className="shrink-0" onClick={() => setNewTplOpen(true)} aria-label="Nueva plantilla">
          <PlusSignIcon className="size-4" />
          <span className="hidden sm:inline">Nueva plantilla</span>
        </Button>
      </AppHeader>

      <main className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {isLoading || templates === null ? (
            Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex min-h-[150px] flex-col justify-between rounded-xl border bg-card p-4">
                <div className="flex items-start gap-3">
                  <Skeleton className="h-9 w-9 rounded-lg" />
                  <div className="flex-1 min-w-0 space-y-2">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-1/3" />
                  </div>
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <Skeleton className="h-8 w-16 rounded-full" />
                  <Skeleton className="h-8 w-16 rounded-full" />
                </div>
              </div>
            ))
          ) : templates.length > 0 ? (
            templates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex min-h-[150px] flex-col justify-between rounded-xl border bg-card p-4 transition-all hover:border-primary/50 hover:shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => router.push(`/plantillas/${tpl.id}`)}
                  className="flex items-start gap-3 text-left"
                >
                  <div className="rounded-lg bg-info/10 p-2 text-info-foreground">
                    <Layout01Icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-semibold">{tpl.name}</h3>
                    <div className="mt-1 flex items-center gap-2 text-2xs text-muted-foreground">
                      <span className="rounded-md bg-muted/60 px-2 py-0.5">{KIND_LABELS[tpl.kind]}</span>
                      <span>{tpl.blocks.length} bloques</span>
                    </div>
                  </div>
                </button>

                <div className="mt-4 flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-full px-2.5"
                    disabled={busyId === tpl.id}
                    onClick={() => handleDuplicate(tpl)}
                    aria-label={`Duplicar ${tpl.name}`}
                  >
                    <Copy01Icon className="size-3.5" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-full px-2.5 text-destructive-foreground hover:text-destructive-foreground"
                    disabled={busyId === tpl.id}
                    onClick={() => setDeleteTarget(tpl)}
                    aria-label={`Eliminar ${tpl.name}`}
                  >
                    <Delete01Icon className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    className="h-8 rounded-full"
                    onClick={() => router.push(`/plantillas/${tpl.id}`)}
                  >
                    Editar
                  </Button>
                </div>
              </div>
            ))
          ) : (
            <div className="col-span-full rounded-2xl border border-dashed bg-muted/20 py-16 text-center text-muted-foreground">
              <Layout01Icon className="mx-auto mb-3 size-12 opacity-20" />
              <p>No hay plantillas todavía.</p>
              <p className="mt-1 text-xs">Al imprimir se usarán los formatos por defecto hasta que crees una.</p>
              <Button type="button" className="mt-4" onClick={() => setNewTplOpen(true)}>
                Crear tu primera plantilla
              </Button>
            </div>
          )}
        </div>
      </main>

      <NewTemplateDialog open={newTplOpen} onClose={() => setNewTplOpen(false)} onCreate={handleCreate} />

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar plantilla?</AlertDialogTitle>
            <AlertDialogDescription>
              Estás a punto de eliminar <strong>{deleteTarget?.name}</strong> de forma permanente. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost">Cancelar</Button>} />
            <AlertDialogClose
              render={<Button variant="ghost" className="bg-destructive hover:bg-destructive/90 text-white">Sí, eliminar</Button>}
              onClick={() => deleteTarget && handleDelete(deleteTarget)}
            />
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
