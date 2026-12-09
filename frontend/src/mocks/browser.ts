import { setupWorker } from "msw/browser";
import { handlers } from "./handlers/index.ts";

export const worker = setupWorker(...handlers);

/**
 * Starts the mock service worker. Only imported (dynamically) from main.tsx
 * when VITE_MOCKS is "true", so it is not part of the production bundle.
 */
export async function enableMocks(): Promise<void> {
  await worker.start();
}
