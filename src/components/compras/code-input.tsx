"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { errorMessage } from "@/components/ordenes/add-item/use-items-target";
import { toastManager } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StarIcon } from "@/components/icons";

/** Código para un producto que llega sin ninguno. */
export const autoCode = () => `P-${Date.now().toString(36).toUpperCase().slice(-6)}`;

/** Código editable de un producto nuevo, con un botón para generarlo. */
export function CodeInput({ label, value, onChange, onCommit }: { label: string; value: string; onChange: (value: string) => void; onCommit: (value: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Input
        size="sm"
        className="min-w-0 flex-1 font-mono"
        aria-label={label}
        placeholder="Sin código"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={() => onCommit(value)}
      />
      <Button
        type="button"
        size="icon-sm"
        variant="outline"
        aria-label={`Generar código: ${label}`}
        title="Generar código"
        onClick={() => {
          const code = autoCode();
          onChange(code);
          onCommit(code);
        }}
      >
        <StarIcon className="size-4" />
      </Button>
    </div>
  );
}

/** Código de un producto que ya existe, editable desde la compra: se guarda en el producto, no en la línea. */
export function ProductCode({ product, label }: { product: { _id: Id<"inventory">; sku?: string; code: string }; label: string }) {
  const update = useMutation(api.inventory.update);
  const saved = product.sku || product.code;
  const [edit, setEdit] = useState<{ from: string; value: string }>({ from: saved, value: saved });
  // Si el código cambia en otro lado, manda el guardado
  const draft = edit.from === saved ? edit.value : saved;

  const commit = (value: string) => {
    const sku = value.trim();
    if (!sku || sku === saved) return setEdit({ from: saved, value: saved });
    update({ id: product._id, sku }).catch((error) => {
      setEdit({ from: saved, value: saved });
      toastManager.add({ type: "error", title: "No se pudo cambiar el código", description: errorMessage(error, "Inténtalo de nuevo.") });
    });
  };

  return <CodeInput label={label} value={draft} onChange={(value) => setEdit({ from: saved, value })} onCommit={commit} />;
}

/** Los códigos con los que se reconoce un producto al buscarlo: el suyo, el interno si es otro y los de parte. */
export function productCodes(item: { sku?: string; code: string; partNumber?: string; altPartNumbers?: string }) {
  const main = item.sku || item.code;
  return [
    main && `Cód. ${main}`,
    // El interno generado (INT-…) no le dice nada a nadie cuando ya hay otro
    item.code && item.code !== main && !item.code.startsWith("INT-") && `Int. ${item.code}`,
    item.partNumber && `Parte ${item.partNumber}`,
    item.altPartNumbers && `Alt. ${item.altPartNumbers}`,
  ].filter(Boolean).join(" · ");
}
