import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { RouterProvider, type RouterHistory } from "@tanstack/react-router";
import type { i18n as I18n } from "i18next";
import { I18nextProvider } from "react-i18next";
import { createI18n, type Language } from "@/i18n/index.ts";
import { createApiClient, type ApiClient, type ApiClientOptions } from "../api/client.ts";
import { ApiContext } from "./api-context.ts";
import { createQueryClient } from "./query-client.ts";
import { createAppRouter, type AppRouter } from "./router.tsx";
import { createSession } from "./session.ts";

export interface AppInstance {
  api: ApiClient;
  queryClient: QueryClient;
  router: AppRouter;
  i18n: I18n;
}

/** Wires the API client, query cache, session, router and translations together. */
export function createAppInstance(
  options: {
    api?: ApiClientOptions;
    queryClient?: QueryClient;
    history?: RouterHistory;
    /** Defaults to the saved choice, then the browser language. */
    language?: Language;
  } = {},
): AppInstance {
  const api = createApiClient(options.api);
  const queryClient = options.queryClient ?? createQueryClient();
  const session = createSession(api);
  const router = createAppRouter({ api, queryClient, session }, options.history);
  const i18n = createI18n(options.language);

  // A session that ends on its own (refresh token expired or revoked) drops
  // cached user data and re-runs the route guards, which redirect to /login.
  api.onSessionEnded(() => {
    queryClient.clear();
    void router.invalidate();
  });

  return { api, queryClient, router, i18n };
}

export function App({ instance }: { instance: AppInstance }) {
  return (
    <I18nextProvider i18n={instance.i18n}>
      <ApiContext value={instance.api}>
        <QueryClientProvider client={instance.queryClient}>
          <RouterProvider router={instance.router} />
        </QueryClientProvider>
      </ApiContext>
    </I18nextProvider>
  );
}
