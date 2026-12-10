import { fileURLToPath } from "node:url";
import { solidStart } from "@solidjs/start/config";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  plugins: [
    tailwindcss(),
    solidStart({ middleware: "./src/middleware.ts" }),
    nitro({
      preset: "node-server",
      compatibilityDate: "2026-11-21",
      // Nitro serves static files before SolidStart's request middleware.
      routeRules: {
        "/**": {
          headers: {
            "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
          },
        },
      },
    }),
  ],
});
