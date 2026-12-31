"use client";

import Link from "next/link";
import { useEffect } from "react";
import { AppHeader } from "@/components/app-header";
import { AlertCircleIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";

/** Si una pantalla falla, el menú sigue ahí y la persona puede reintentar o salir. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <>
    <AppHeader title="Error" />
    <main role="alert" className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <AlertCircleIcon className="size-10 text-muted-foreground" aria-hidden="true" />
      <div className="space-y-1">
        <h1 className="text-base font-semibold">No se pudo mostrar esta pantalla</h1>
        <p className="max-w-sm text-sm text-muted-foreground">Lo que habías guardado sigue a salvo. Inténtalo de nuevo; si continúa, vuelve al inicio.</p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" render={<Link href="/inicio" />}>Ir al inicio</Button>
        <Button onClick={() => retry()}>Reintentar</Button>
      </div>
    </main>
    </>
  );
}
