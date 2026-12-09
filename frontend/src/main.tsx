import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, createAppInstance } from "./app/App.tsx";
import "./index.css";
import { initTheme } from "./theme/theme.ts";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element #root not found");
}

initTheme();

// A literal `import.meta.env` check, so a production build drops the mocks entirely.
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
