import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App, createAppInstance } from "./app/App.tsx";
import "./index.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element #root not found");
}

const instance = createAppInstance();

createRoot(rootElement).render(
  <StrictMode>
    <App instance={instance} />
  </StrictMode>,
);
