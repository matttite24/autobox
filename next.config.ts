import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Las pantallas no traen datos del servidor (llegan en vivo desde Convex), así que reutilizarlas es seguro
    staleTimes: { dynamic: 300, static: 300 },
  },
};

export default nextConfig;
