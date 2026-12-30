import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";
import { esClavePublica } from "./src/platform/configuracion.ts";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  if (!esClavePublica(env.VITE_SUPABASE_ANON_KEY ?? "")) {
    throw new Error("VITE_SUPABASE_ANON_KEY contiene una clave de servicio. Usá la clave pública.");
  }
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: "script-defer",
        includeAssets: ["icono.svg", "apple-touch-icon.png"],
        manifest: {
          name: "Cuidado del bebé",
          short_name: "Bebé",
          description: "El cuidado del bebé, compartido entre dos cuidadores.",
          lang: "es-AR",
          start_url: "/",
          scope: "/",
          display: "standalone",
          background_color: "#f7f3ee",
          theme_color: "#f7f3ee",
          icons: [
            { src: "/icono-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icono-512.png", sizes: "512x512", type: "image/png" },
            { src: "/icono-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        // Solo el shell y los assets estáticos. Los datos del hogar viven en IndexedDB.
        workbox: {
          globPatterns: ["**/*.{html,js,css,svg,png,webmanifest}"],
          navigateFallback: "/index.html",
          runtimeCaching: [],
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    test: {
      include: ["src/**/*.test.{ts,tsx}"],
      // Una zona de máquina distinta a la de los hogares de prueba.
      env: { TZ: "Pacific/Kiritimati" },
    },
  };
});
