import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  localStorage.clear();
  backend = fakeBackend();
  backend.hasRefreshCookie = true;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function setWidth(layout: "mobile" | "tablet" | "desktop") {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width") ? layout === "mobile" : layout === "desktop",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function renderApp(path = "/wallets") {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup();
}

describe("notifications (desktop panel)", () => {
  it("words the server's notifications and marks them read there", async () => {
    backend.notifications = [
      {
        id: "n1",
        kind: "sync_done",
        params: { imported: 12 },
        created_at: new Date().toISOString(),
        read: false,
      },
    ];

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));

    const panel = await screen.findByRole("dialog");

    expect(within(panel).getByText("12 new transactions added.")).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: "Mark all as read" }));

    await waitFor(() => expect(backend.notifications[0]?.read).toBe(true));
  });

  it("is empty without a notifications source, with no unread dot", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Notifications" }));

    expect(await screen.findByText(/No notifications yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark all as read" })).not.toBeInTheDocument();
  });

  it("lists the notifications with the unread count on the bell", async () => {
    vi.stubEnv("VITE_MOCKS", "true");

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Notifications, 4 unread" }));

    const panel = await screen.findByRole("dialog");

    expect(within(panel).getByText("Import finished")).toBeInTheDocument();
    expect(within(panel).getByText("Monobank sync error")).toBeInTheDocument();
    expect(within(panel).getByText("Exchange rates updated")).toBeInTheDocument();
    expect(within(panel).getByText(/^10.*ago$/)).toBeInTheDocument();
  });

  it("closes with Escape", async () => {
    vi.stubEnv("VITE_MOCKS", "true");

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: /^Notifications/ }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("marks one read and goes where it leads", async () => {
    vi.stubEnv("VITE_MOCKS", "true");

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Notifications, 4 unread" }));
    await user.click(await screen.findByRole("button", { name: /Import finished/ }));

    expect(await screen.findByRole("heading", { name: "Import statements" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Notifications, 3 unread" })).toBeInTheDocument();
  });

  it("only marks read an item that leads nowhere", async () => {
    vi.stubEnv("VITE_MOCKS", "true");

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Notifications, 4 unread" }));
    await user.click(await screen.findByRole("button", { name: /Exchange rates updated/ }));

    expect(screen.queryByRole("heading", { name: "Import statements" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Notifications, 3 unread" })).toBeInTheDocument();
  });

  it("marks everything read and removes the dot", async () => {
    vi.stubEnv("VITE_MOCKS", "true");

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Notifications, 4 unread" }));
    await user.click(await screen.findByRole("button", { name: "Mark all as read" }));

    expect(await screen.findByRole("button", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.queryByText("Unread")).not.toBeInTheDocument();
  });
});

describe("notifications (mobile screen)", () => {
  beforeEach(() => setWidth("mobile"));

  it("opens from the bell as a screen of its own", async () => {
    vi.stubEnv("VITE_MOCKS", "true");

    const user = renderApp();

    await user.click(await screen.findByRole("link", { name: "Notifications, 4 unread" }));

    expect(await screen.findByRole("heading", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.getByText("Import finished")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "All read" }));

    expect(await screen.findByRole("link", { name: "Notifications" })).toBeInTheDocument();
  });

  it("shows the empty state", async () => {
    renderApp("/notifications");

    expect(await screen.findByText(/No notifications yet/)).toBeInTheDocument();
  });
});
