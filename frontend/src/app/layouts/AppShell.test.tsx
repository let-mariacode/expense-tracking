import { render, screen, within } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { I18nextProvider } from "react-i18next";
import { describe, expect, it } from "vitest";
import { createI18n } from "@/i18n/index.ts";
import { AppShell } from "./AppShell.tsx";
import { NAV_ITEMS } from "./nav-items.ts";
import type { ShellLayout } from "./use-layout.ts";

async function renderShell(layout: ShellLayout) {
  const root = createRootRoute({
    component: () => (
      <AppShell layout={layout} user={{ name: "nick" }}>
        <Outlet />
      </AppShell>
    ),
  });

  const routes = [...NAV_ITEMS.map((item) => item.to), "/profile"].map((path) =>
    createRoute({ getParentRoute: () => root, path, component: () => <p>page</p> }),
  );

  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: ["/transactions"] }),
  });

  await router.load();

  render(
    <I18nextProvider i18n={createI18n()}>
      <RouterProvider router={router as never} />
    </I18nextProvider>,
  );

  return screen.findByRole("navigation", { name: "Main navigation" });
}

describe("AppShell", () => {
  it("desktop: lists the seven items in order with the active one marked, plus the profile card", async () => {
    const nav = await renderShell("desktop");
    const links = within(nav).getAllByRole("link");

    expect(
      links.map((link) => link.getAttribute("aria-label") ?? link.textContent?.trim()),
    ).toEqual([
      "Home",
      "Wallets",
      "Transactions",
      "Analytics",
      "Import",
      "Monobank",
      "Categories",
      expect.stringMatching(/^Profile and settings/),
    ]);
    expect(within(nav).getByRole("link", { name: "Transactions" })).toHaveAttribute(
      "data-status",
      "active",
    );
    expect(within(nav).getByRole("link", { name: /^Profile and settings/ })).toHaveAttribute(
      "href",
      "/profile",
    );
    expect(within(nav).getByText("EN · Dark theme")).toBeInTheDocument();
  });

  it("home is not marked active on another page", async () => {
    const nav = await renderShell("desktop");

    expect(within(nav).getByRole("link", { name: "Home" })).not.toHaveAttribute(
      "data-status",
      "active",
    );
  });

  it("tablet: icon-only items named by aria-label, avatar opens the profile", async () => {
    const nav = await renderShell("tablet");

    for (const name of [
      "Home",
      "Wallets",
      "Transactions",
      "Analytics",
      "Import",
      "Monobank",
      "Categories",
    ]) {
      expect(within(nav).getByRole("link", { name })).toHaveTextContent("");
    }

    expect(within(nav).getByRole("link", { name: "Profile" })).toHaveAttribute("href", "/profile");
  });

  it("mobile: bottom bar with four tabs and a centre add button, plus the header bell", async () => {
    const nav = await renderShell("mobile");

    expect(
      within(nav)
        .getAllByRole("link")
        .map((l) => l.getAttribute("aria-label") ?? l.textContent),
    ).toEqual(["Wallets", "Operations", "Analytics", "More"]);

    // The centre "+" opens the add dialog rather than navigating.
    expect(within(nav).getByRole("button", { name: "Add transaction" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "More" })).toHaveAttribute("href", "/profile");
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute(
      "href",
      "/notifications",
    );
  });

  it("has no toolbar strip: language, theme and log out live on the profile page", async () => {
    for (const layout of ["desktop", "tablet", "mobile"] as const) {
      await renderShell(layout);

      expect(screen.queryByRole("button", { name: "Log out" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Українська" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Light" })).not.toBeInTheDocument();

      document.body.innerHTML = "";
    }
  });
});
