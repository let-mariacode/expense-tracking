import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AppShell, type ShellUser } from "./AppShell.tsx";
import { NAV_ITEMS } from "./nav-items.ts";
import type { ShellLayout } from "./use-layout.ts";

// The shell in each layout, dark and light side by side. Panels set data-theme
// themselves; the profile card's theme name follows the toolbar's Theme global.

const USER: ShellUser = { name: "nick" };

function Page() {
  const { t } = useTranslation();

  return <p className="text-14 text-muted-foreground">{t("ui.sampleSave")}</p>;
}

function makeRouter(layout: ShellLayout) {
  const root = createRootRoute({
    component: () => (
      <AppShell layout={layout} user={USER} onLogout={() => undefined} loggingOut={false}>
        <Outlet />
      </AppShell>
    ),
  });

  const paths = [...NAV_ITEMS.map((item) => item.to), "/profile"];

  // "/" is the home item; the others are plain placeholder pages.
  const routes = paths.map((path) =>
    createRoute({ getParentRoute: () => root, path, component: Page }),
  );

  return createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: ["/transactions"] }),
  });
}

function Panel(props: { layout: ShellLayout; width: string; theme: "dark" | "light" }) {
  const [router] = useState(() => makeRouter(props.layout));

  // transform-gpu makes this the containing block of the fixed bottom bar.
  return (
    <div
      data-theme={props.theme}
      className={`${props.width} h-200 shrink-0 transform-gpu overflow-hidden rounded-12 border border-border bg-background text-foreground`}
    >
      <RouterProvider router={router as never} />
    </div>
  );
}

function Both(props: { layout: ShellLayout; width: string }) {
  return (
    <div className="flex flex-col gap-6 overflow-auto p-6">
      <Panel {...props} theme="dark" />

      <Panel {...props} theme="light" />
    </div>
  );
}

const meta = { title: "Layout/AppShell" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop1440: Story = { render: () => <Both layout="desktop" width="w-360" /> };

export const Tablet820: Story = { render: () => <Both layout="tablet" width="w-205" /> };

export const Mobile390: Story = { render: () => <Both layout="mobile" width="w-97.5" /> };
