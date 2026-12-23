import { rmSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const env = loadEnv("development", fileURLToPath(new URL(".", import.meta.url)), "BACKEND_");

const backendUrl = env.BACKEND_URL || "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: "exclude-msw-worker",
      apply: "build",
      closeBundle() {
        rmSync(fileURLToPath(new URL("./dist/mockServiceWorker.js", import.meta.url)), {
          force: true,
        });
      },
    },
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: {
    rolldownOptions: {
      output: {
        // Libraries every screen needs, apart from the app code: a release leaves them cached.
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            { name: "vendor", test: /node_modules[\\/](zod|@tanstack|i18next|decimal\.js)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": backendUrl,
      "/health": backendUrl,
    },
  },
});
