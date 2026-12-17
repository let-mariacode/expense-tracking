import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App, createAppInstance } from "./app/App.tsx";
import { initTheme } from "./theme/theme.ts";

import "./index.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element #root not found");
}

initTheme();

if (import.meta.env.VITE_MOCKS === "true") {
  const { enableMocks } = await import("./mocks/browser.ts");

  await enableMocks();
}

const instance = createAppInstance();

createRoot(rootElement).render(
  <StrictMode>
    <App instance={instance} />
  </StrictMode>,
);
