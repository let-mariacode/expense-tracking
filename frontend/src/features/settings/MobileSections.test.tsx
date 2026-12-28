import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { describe, expect, it } from "vitest";

import { createI18n } from "@/i18n/index.ts";

import { MobileSections } from "./MobileSections.tsx";

describe("MobileSections", () => {
  it("links to Wallets, Import, Monobank and Categories", async () => {
    const root = createRootRoute({ component: MobileSections });

    const routes = ["/wallets", "/imports", "/monobank", "/categories"].map((path) =>
      createRoute({ getParentRoute: () => root, path, component: () => null }),
    );

    const router = createRouter({
      routeTree: root.addChildren(routes),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });

    await router.load();

    render(
      <I18nextProvider i18n={createI18n()}>
        <RouterProvider router={router as never} />
      </I18nextProvider>,
    );

    const nav = await screen.findByRole("navigation", { name: "Sections" });

    const links = nav.querySelectorAll("a");

    expect([...links].map((a) => a.getAttribute("href"))).toEqual([
      "/wallets",
      "/imports",
      "/monobank",
      "/categories",
    ]);
  });
});
