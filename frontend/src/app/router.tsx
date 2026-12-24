import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import type { ApiClient } from "../api/client.ts";
import { LoginPage } from "../features/auth/LoginPage.tsx";
import { meQueryOptions } from "../features/auth/queries.ts";
import { isOnboardingDone } from "../features/onboarding/onboarding-flag.ts";
import { walletsQueryOptions } from "../features/wallets/queries.ts";

import { ConnectionLost, isUnreachable } from "./ConnectionLost.tsx";
import { AppLayout } from "./layouts/AppLayout.tsx";
import { NotFoundPage } from "./NotFoundPage.tsx";
import type { Session } from "./session.ts";

// Each page is its own chunk, so that the first screen does not download every other one.
const AnalyticsPage = lazyRouteComponent(
  () => import("../features/analytics/AnalyticsPage.tsx"),
  "AnalyticsPage",
);
const ForgotPasswordPage = lazyRouteComponent(
  () => import("../features/auth/ForgotPasswordPage.tsx"),
  "ForgotPasswordPage",
);
const ResetPasswordPage = lazyRouteComponent(
  () => import("../features/auth/ResetPasswordPage.tsx"),
  "ResetPasswordPage",
);
const VerifyEmailPage = lazyRouteComponent(
  () => import("../features/auth/VerifyEmailPage.tsx"),
  "VerifyEmailPage",
);
const RegisterPage = lazyRouteComponent(
  () => import("../features/auth/RegisterPage.tsx"),
  "RegisterPage",
);
const CategoriesPage = lazyRouteComponent(
  () => import("../features/categories/CategoriesPage.tsx"),
  "CategoriesPage",
);
const HomePage = lazyRouteComponent(() => import("../features/home/HomePage.tsx"), "HomePage");
const ImportsPage = lazyRouteComponent(
  () => import("../features/imports/ImportsPage.tsx"),
  "ImportsPage",
);
const MonobankPage = lazyRouteComponent(
  () => import("../features/monobank/MonobankPage.tsx"),
  "MonobankPage",
);
const NotificationsPage = lazyRouteComponent(
  () => import("../features/notifications/NotificationsPage.tsx"),
  "NotificationsPage",
);
const OnboardingPage = lazyRouteComponent(
  () => import("../features/onboarding/OnboardingPage.tsx"),
  "OnboardingPage",
);
const SettingsPage = lazyRouteComponent(
  () => import("../features/settings/SettingsPage.tsx"),
  "SettingsPage",
);
const TransactionsPage = lazyRouteComponent(
  () => import("../features/transactions/TransactionsPage.tsx"),
  "TransactionsPage",
);
const WalletsPage = lazyRouteComponent(
  () => import("../features/wallets/WalletsPage.tsx"),
  "WalletsPage",
);

export interface RouterContext {
  api: ApiClient;
  queryClient: QueryClient;
  session: Session;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  notFoundComponent: NotFoundPage,
});

const redirectToApp = async ({ context }: { context: RouterContext }) => {
  // Without an answer the sign-in page is shown as it is: it reports its own connection errors.
  const signedIn = await context.session.isAuthenticated().catch(() => false);

  if (signedIn) throw redirect({ to: "/" });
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

// Open to a signed-in browser too: the link in the letter must work there as well.
const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  component: ResetPasswordPage,
});

const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/verify-email",
  component: VerifyEmailPage,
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

    if (isOnboardingDone(me.id)) throw redirect({ to: "/" });

    const wallets = await context.queryClient.fetchQuery({
      ...walletsQueryOptions(context.api),
      staleTime: 0,
    });

    if (wallets.length > 0) throw redirect({ to: "/" });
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
  component: HomePage,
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

// The address people type: the page lives at /imports.
const importAliasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/import",
  beforeLoad: () => {
    throw redirect({ to: "/imports", replace: true });
  },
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
  resetPasswordRoute,
  verifyEmailRoute,
  welcomeRoute,
  importAliasRoute,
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
    // Always the root page: it brings its own navigation, which would otherwise be drawn twice.
    notFoundMode: "root",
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

function RouteError({ error }: { error: unknown }) {
  const { t } = useTranslation();

  if (isUnreachable(error)) return <ConnectionLost error={error} />;

  return (
    <div role="alert" className="p-6 text-sm">
      {t("routes.error")} <a href="/">{t("routes.reload")}</a>
    </div>
  );
}
