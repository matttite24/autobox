"use client";

import { ConvexReactClient } from "convex/react";
import { ConvexAuthNextjsProvider } from "@convex-dev/auth/nextjs";
import { ConvexQueryCacheProvider } from "convex-helpers/react/cache";
import { ReactNode } from "react";

/**
 * Un fallo de una mutación (p. ej. "No se puede eliminar: tiene órdenes asociadas") ya llega a cada pantalla como
 * excepción y se muestra en un aviso. El cliente de Convex además lo escribe con console.error, y el overlay de
 * desarrollo de Next lo muestra como un error de la aplicación. Esas líneas ("[CONVEX …]") bajan a advertencia:
 * siguen en la consola, pero ya no abren el overlay. Los errores que no son de funciones de Convex no cambian.
 */
const convexLogger = {
  logVerbose: () => {},
  log: (...args: unknown[]) => console.log(...args),
  warn: (...args: unknown[]) => console.warn(...args),
  error: (...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].startsWith("[CONVEX")) console.warn(...args);
    else console.error(...args);
  },
};

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!, { logger: convexLogger });

export function ConvexClientProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexAuthNextjsProvider client={convex}>
      {/* Las consultas siguen vivas unos minutos al salir de una pantalla: al volver los datos ya están. */}
      <ConvexQueryCacheProvider expiration={5 * 60_000} maxIdleEntries={60}>
        {children}
      </ConvexQueryCacheProvider>
    </ConvexAuthNextjsProvider>
  );
}
