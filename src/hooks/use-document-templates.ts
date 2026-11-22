"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { templateFromDoc, type BlockTemplate } from "@/lib/block-templates";

// Lista las plantillas de documentos de la organización desde la tabla
// document_templates, migrando una sola vez las que vivían en el campo
// legacy organization_settings.blockTemplates (string JSON).
export function useDocumentTemplates(orgId: Id<"organizations"> | null | undefined): {
  templates: BlockTemplate[] | null;
  isLoading: boolean;
} {
  const docs = useQuery(api.templates.list, orgId ? { orgId } : "skip");
  const migrate = useMutation(api.templates.migrateLegacy);
  const migratedRef = useRef(false);

  useEffect(() => {
    if (!orgId || docs === undefined || docs.length > 0 || migratedRef.current) return;
    migratedRef.current = true;
    migrate({ orgId }).catch(() => {
      // idempotente: si falla se reintenta en la próxima sesión
    });
  }, [orgId, docs, migrate]);

  return {
    templates: docs?.map(templateFromDoc) ?? null,
    isLoading: docs === undefined,
  };
}
