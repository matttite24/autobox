"use client";

import { useRef, useState } from "react";
import { Upload01Icon } from "hugeicons-react";
import { cn } from "@/lib/utils";

export function FileDrop({ onFile, busy }: { onFile: (file: File) => void; busy: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <>
      <button
        type="button"
        disabled={busy}
        className={cn(
          "flex w-full flex-col items-center gap-3 rounded-xl border-2 border-dashed p-12 text-center outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/24",
          dragging ? "border-foreground bg-muted" : "hover:bg-muted/40",
        )}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files[0];
          if (file) onFile(file);
        }}
      >
        <Upload01Icon className="size-6 text-muted-foreground" aria-hidden="true" />
        <span className="text-sm font-medium">{busy ? "Leyendo archivo…" : "Arrastra o elige un archivo"}</span>
        <span className="text-xs text-muted-foreground">Excel (.xlsx) o CSV</span>
      </button>
      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv"
        aria-label="Archivo a importar"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Permite volver a elegir el mismo archivo tras corregirlo
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}
