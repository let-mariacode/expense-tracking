import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import type { ApiClient } from "../api/client.ts";
import { AnalyticsPage } from "../features/analytics/AnalyticsPage.tsx";
import { ForgotPasswordPage } from "../features/auth/ForgotPasswordPage.tsx";
import { LoginPage } from "../features/auth/LoginPage.tsx";
import { meQueryOptions } from "../features/auth/queries.ts";
import { RegisterPage } from "../features/auth/RegisterPage.tsx";
import { CategoriesPage } from "../features/categories/CategoriesPage.tsx";
import { ImportsPage } from "../features/imports/ImportsPage.tsx";
import { MonobankPage } from "../features/monobank/MonobankPage.tsx";
import { NotificationsPage } from "../features/notifications/NotificationsPage.tsx";
import { isOnboardingDone } from "../features/onboarding/onboarding-flag.ts";
import { OnboardingPage } from "../features/onboarding/OnboardingPage.tsx";
import { SettingsPage } from "../features/settings/SettingsPage.tsx";
import { TransactionsPage } from "../features/transactions/TransactionsPage.tsx";
import { walletsQueryOptions } from "../features/wallets/queries.ts";
import { WalletsPage } from "../features/wallets/WalletsPage.tsx";

import { AppLayout } from "./layouts/AppLayout.tsx";
import type { Session } from "./session.ts";

export interface RouterContext {
  api: ApiClient;
  queryClient: QueryClient;
  session: Session;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFound,
});

const redirectToApp = async ({ context }: { context: RouterContext }) => {
  if (await context.session.isAuthenticated()) throw redirect({ to: "/transactions" });
};

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  validateSearch: z.object({ redirect: z.string().optional().catch(undefined) }),
  beforeLoad: redirectToApp,
  component: LoginPage,
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/forgot-password",
  beforeLoad: redirectToApp,
  component: ForgotPasswordPage,
});

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/register",
  beforeLoad: redirectToApp,
  component: RegisterPage,
});

const welcomeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/welcome",
  beforeLoad: async ({ context, location }) => {
    if (!(await context.session.isAuthenticated())) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }

    const me = await context.queryClient.ensureQueryData(meQueryOptions(context.api));

    if (isOnboardingDone(me.id)) throw redirect({ to: "/transactions" });

    const wallets = await context.queryClient.fetchQuery({
      ...walletsQueryOptions(context.api),
      staleTime: 0,
    });

    if (wallets.length > 0) throw redirect({ to: "/transactions" });
  },
  component: OnboardingPage,
});

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: async ({ context, location }) => {
    if (!(await context.session.isAuthenticated())) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }
  },
  component: AppLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/transactions" });
  },
});

const profileRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/profile",
  component: SettingsPage,
});

const transactionsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/transactions",
  component: TransactionsPage,
});

const analyticsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/analytics",
  component: AnalyticsPage,
});

const walletsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/wallets",
  component: WalletsPage,
});

const importsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/imports",
  component: ImportsPage,
});

const monobankRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/monobank",
  component: MonobankPage,
});

const categoriesRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/categories",
  component: CategoriesPage,
});

const notificationsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/notifications",
  component: NotificationsPage,
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  registerRoute,
  forgotPasswordRoute,
  welcomeRoute,
  appRoute.addChildren([
    indexRoute,
    transactionsRoute,
    analyticsRoute,
    walletsRoute,
    importsRoute,
    monobankRoute,
    categoriesRoute,
    notificationsRoute,
    profileRoute,
  ]),
]);

export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  return createRouter({
    routeTree,
    context,
    ...(history ? { history } : {}),
    defaultPendingComponent: Loading,
    defaultErrorComponent: RouteError,
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}

function Loading() {
  const { t } = useTranslation();

  return <output className="block p-6 text-sm text-muted-foreground">{t("common.loading")}</output>;
}

function RouteError() {
  const { t } = useTranslation();

  return (
    <div role="alert" className="p-6 text-sm">
      {t("routes.error")} <a href="/">{t("routes.reload")}</a>
    </div>
  );
}

function NotFound() {
  const { t } = useTranslation();

  return (
    <main className="p-6 text-sm">
      <h1 className="mb-2 text-lg font-semibold">{t("routes.notFoundTitle")}</h1>
      <Link to="/profile" className="underline underline-offset-4">
        {t("routes.notFoundLink")}
      </Link>
    </main>
  );
}
