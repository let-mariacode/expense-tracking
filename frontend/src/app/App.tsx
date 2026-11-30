import { useEffect, useState } from "react";

type BackendStatus = "checking" | "ok" | "unreachable";

// Placeholder shell. It only confirms the frontend can reach the backend
// through the dev proxy; real features land under src/features/.
export function App() {
  const [status, setStatus] = useState<BackendStatus>("checking");

  useEffect(() => {
    const controller = new AbortController();

    const checkHealth = async () => {
      try {
        const response = await fetch("/health", { signal: controller.signal });
        const body: unknown = await response.json();

        const ok =
          response.ok &&
          typeof body === "object" &&
          body !== null &&
          (body as { status?: unknown }).status === "ok";

        setStatus(ok ? "ok" : "unreachable");
      } catch (error: unknown) {
        if (!controller.signal.aborted) {
          console.error("Backend health check failed", error);
          setStatus("unreachable");
        }
      }
    };

    void checkHealth();

    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>Expense Tracking</h1>
      <p>Backend: {status}</p>
    </main>
  );
}
