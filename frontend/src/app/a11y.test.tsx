import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { configureAxe } from "vitest-axe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fakeBackend } from "../test/fake-backend.ts";
import { App, createAppInstance } from "./App.tsx";

// axe on the real screens, in both themes. jsdom has no layout, so colour contrast cannot be
// computed here: that rule is off, and contrast is checked from the tokens in src/design.
const axe = configureAxe({ rules: { "color-contrast": { enabled: false } } });

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  localStorage.clear();
  backend = fakeBackend();
  backend.hasRefreshCookie = true;
});

afterEach(() => {
  delete document.documentElement.dataset["theme"];
});

function renderApp(path: string) {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
    language: "en",
  });

  const view = render(<App instance={instance} />);

  return { user: userEvent.setup(), view };
}

async function violations(container: Element) {
  const results = await axe(container);

  return results.violations.map((item) => `${item.id}: ${item.help} (${item.nodes.length})`);
}

const SCREENS: [string, string | RegExp][] = [
  ["/wallets", "Wallets"],
  ["/transactions", "Transactions"],
  ["/analytics", /./],
  ["/imports", "Import statements"],
  ["/categories", "Categories"],
  ["/monobank", "Monobank"],
  ["/notifications", "Notifications"],
  ["/profile", "Settings"],
];

describe.each(["dark", "light"] as const)("axe, %s theme", (theme) => {
  beforeEach(() => {
    document.documentElement.dataset["theme"] = theme;
  });

  it.each(SCREENS)("%s has no violations", async (path, heading) => {
    const { view } = renderApp(path);

    await screen.findAllByRole("heading", { name: heading });
    await waitFor(() => expect(view.container.querySelector("[aria-busy=true]")).toBeNull());

    expect(await violations(view.container)).toEqual([]);
  });

  it("login and register have no violations", async () => {
    backend.hasRefreshCookie = false;

    const { view } = renderApp("/login");

    await screen.findByRole("heading", { name: "Log in" });

    expect(await violations(view.container)).toEqual([]);
  });

  it("the notifications panel, the settings dialogs and the delete confirmation have none", async () => {
    const { user } = renderApp("/profile");

    await user.click(await screen.findByRole("button", { name: "Delete account" }));
    expect(await violations(await screen.findByRole("dialog"))).toEqual([]);
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(await screen.findByRole("button", { name: "Change password" }));
    expect(await violations(await screen.findByRole("dialog"))).toEqual([]);
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Notifications" }));
    expect(await violations(await screen.findByRole("dialog"))).toEqual([]);
  });
});
