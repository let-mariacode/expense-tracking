import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { useState } from "react";
import type { ApiClient } from "@/api/client.ts";
import { ApiContext } from "@/app/api-context.ts";
import { OnboardingPage } from "@/features/onboarding/OnboardingPage.tsx";
import { ForgotPasswordPage } from "./ForgotPasswordPage.tsx";
import { LoginPage } from "./LoginPage.tsx";
import { RegisterPage } from "./RegisterPage.tsx";

// Auth and onboarding screens, dark and light stacked. The layout follows the
// window width (promo panel from 1024px, card chrome from 640px): use the
// Storybook viewport or resize the window to see the tablet and mobile forms.

const CURRENCIES = [
  { code: "UAH", name: "Ukrainian Hryvnia", minor_units: 2 },
  { code: "USD", name: "US Dollar", minor_units: 2 },
  { code: "EUR", name: "Euro", minor_units: 2 },
];

// Just enough of the API for these pages; nothing is sent anywhere.
const api = {
  getCurrencies: async () => CURRENCIES,
  getMe: async () => ({ id: "story", base_currency: "UAH" }),
  createWallet: async () => ({}),
} as unknown as ApiClient;

type Page = () => React.JSX.Element;

const PATHS = ["/login", "/register", "/forgot-password", "/welcome"] as const;

function makeRouter(path: string, page: Page) {
  const root = createRootRoute();

  const routes = PATHS.map((to) =>
    createRoute({ getParentRoute: () => root, path: to, component: page }),
  );

  return createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
}

function Panel(props: { path: string; page: Page; theme: "dark" | "light" }) {
  const [router] = useState(() => makeRouter(props.path, props.page));
  const [client] = useState(() => new QueryClient());

  return (
    <div data-theme={props.theme} className="bg-background">
      <ApiContext value={api}>
        <QueryClientProvider client={client}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </ApiContext>
    </div>
  );
}

function Both(props: { path: string; page: Page }) {
  return (
    <div className="flex flex-col">
      <Panel {...props} theme="dark" />

      <Panel {...props} theme="light" />
    </div>
  );
}

const meta = { title: "Screens/Auth" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const Login: Story = { render: () => <Both path="/login" page={LoginPage} /> };

export const Register: Story = { render: () => <Both path="/register" page={RegisterPage} /> };

export const ForgotPassword: Story = {
  render: () => <Both path="/forgot-password" page={ForgotPasswordPage} />,
};

export const Onboarding: Story = { render: () => <Both path="/welcome" page={OnboardingPage} /> };
