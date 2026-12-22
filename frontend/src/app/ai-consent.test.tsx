import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { fakeBackend } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

const TITLE = "Allow AI category suggestions?";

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

const sent = () => JSON.parse(backend.lastRequest("PATCH", "/api/v1/users/me")?.body ?? "null");

describe("AI suggestions consent", () => {
  it.each(["/welcome", "/"])("is asked on %s until answered", async (path) => {
    backend.aiConsentPending();

    const user = renderApp(path);

    expect(await screen.findByRole("dialog", { name: TITLE })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Keep off" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent()).toEqual({ ai_suggestions: false });
  });

  it("sends a yes", async () => {
    backend.aiConsentPending();

    const user = renderApp("/");

    await user.click(await screen.findByRole("button", { name: "Turn on" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent()).toEqual({ ai_suggestions: true });
  });

  it("sends nothing when closed without an answer", async () => {
    backend.aiConsentPending();

    const user = renderApp("/");

    await screen.findByRole("dialog", { name: TITLE });
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(backend.count("PATCH", "/api/v1/users/me")).toBe(0);
  });

  it("is not asked of someone who has answered", async () => {
    renderApp("/");

    expect(await screen.findByRole("heading", { name: /^Good day/ })).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
