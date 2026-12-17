import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { fakeBackend } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  localStorage.clear();
  backend = fakeBackend();
  backend.hasRefreshCookie = true;
});

function renderApp(path: string) {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup();
}

describe("keyboard", () => {
  it("opens the notifications panel with Enter, keeps focus inside, and returns it on Escape", async () => {
    const user = renderApp("/wallets");

    const bell = await screen.findByRole("button", { name: "Notifications" });

    bell.focus();
    await user.keyboard("{Enter}");

    const panel = await screen.findByRole("dialog");

    await waitFor(() => expect(panel.contains(document.activeElement)).toBe(true));

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(bell).toHaveFocus());
  });

  it("confirmation dialog: focus goes in, Tab stays inside, Escape closes and focus returns", async () => {
    const user = renderApp("/profile");

    const trigger = await screen.findByRole("button", { name: "Sign out everywhere" });

    trigger.focus();
    await user.keyboard("{Enter}");

    const dialog = await screen.findByRole("alertdialog");

    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    for (let index = 0; index < 6; index += 1) {
      await user.tab();

      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("the form dialog traps focus and returns it to the button that opened it", async () => {
    const user = renderApp("/profile");

    const trigger = await screen.findByRole("button", { name: "Change password" });

    trigger.focus();
    await user.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog", { name: "Change password" });

    for (let index = 0; index < 6; index += 1) {
      await user.tab();

      expect(dialog.contains(document.activeElement)).toBe(true);
    }

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
