import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Finanzas se separó en Caja diaria y Bancos: los enlaces guardados siguen funcionando
  async redirects() {
    return [
      { source: "/finanzas", destination: "/caja", permanent: false },
      { source: "/finanzas/cajas", destination: "/caja/cierres", permanent: false },
      { source: "/finanzas/conciliacion", destination: "/bancos/conciliacion", permanent: false },
    ];
  },
  experimental: {
    // Las pantallas no traen datos del servidor (llegan en vivo desde Convex), así que reutilizarlas es seguro
    staleTimes: { dynamic: 300, static: 300 },
  },
};

export default nextConfig;
