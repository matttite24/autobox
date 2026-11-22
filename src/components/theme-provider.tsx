"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider, useTheme as useNextTheme } from "next-themes";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider 
      attribute="class" 
      defaultTheme="system" 
      enableSystem
      disableTransitionOnChange
      // next-themes escribe un <script> para evitar el parpadeo al cargar. React 19 avisa si un componente de cliente
      // renderiza uno ejecutable: en el navegador va como JSON (no se ejecuta; el servidor ya corrió el script real).
      scriptProps={{ type: typeof window === "undefined" ? undefined : "application/json" }}
    >
      {children}
    </NextThemesProvider>
  );
}

export function useTheme() {
  return useNextTheme();
}

