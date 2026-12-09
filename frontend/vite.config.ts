import { rmSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// In development the browser talks only to the Vite dev server, which forwards
// API calls to the backend. This keeps the frontend same-origin and avoids CORS
// setup while the backend has none.
// BACKEND_URL comes from the shell or frontend/.env (see .env.example).
const env = loadEnv("development", fileURLToPath(new URL(".", import.meta.url)), "BACKEND_");

const backendUrl = env.BACKEND_URL || "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      // public/mockServiceWorker.js belongs to the dev mocks; keep it out of the build.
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
    // "@/..." points at src/, as shadcn/ui components expect.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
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
