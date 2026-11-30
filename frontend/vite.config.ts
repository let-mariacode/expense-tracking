import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the browser talks only to the Vite dev server, which forwards
// API calls to the backend. This keeps the frontend same-origin and avoids CORS
// setup while the backend has none.
const backendUrl = process.env.BACKEND_URL ?? "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [react()],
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
