import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_STORAGE_KEY } from "../theme/theme.ts";
import { fakeBackend } from "../test/fake-backend.ts";
import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  localStorage.clear();
  backend = fakeBackend();
  backend.hasRefreshCookie = true;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete document.documentElement.dataset["theme"];
});

function renderApp() {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: ["/profile"] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup();
}

function stubSystemTheme(light: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-color-scheme: light") ? light : false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

describe("settings page", () => {
  it("shows the four sections with the design's rows", async () => {
    renderApp();

    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();

    for (const name of ["Profile", "Appearance and language", "Security", "Your data"]) {
      expect(await screen.findByRole("heading", { name })).toBeInTheDocument();
    }

    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete account" })).toBeInTheDocument();
  });

  it("switches the theme, including following the system", async () => {
    stubSystemTheme(true);

    const user = renderApp();

    await user.click(await screen.findByRole("radio", { name: "Light" }));

    expect(document.documentElement.dataset["theme"]).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");

    await user.click(screen.getByRole("radio", { name: "Dark" }));

    expect(document.documentElement.dataset["theme"]).toBe("dark");

    await user.click(screen.getByRole("radio", { name: "Auto" }));

    expect(document.documentElement.dataset["theme"]).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("auto");
  });

  it("switches the display currency with the three main ones or the select", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("radio", { name: "$ USD" }));

    expect(localStorage.getItem("display-currency")).toBe("USD");
    expect(screen.getByLabelText("Show in")).toHaveValue("USD");
  });

  it("explains that changing the name does nothing yet", async () => {
    const user = renderApp();

    const row = (await screen.findByText("Name")).closest("div.flex") as HTMLElement;

    await user.click(within(row).getByRole("button", { name: "Change" }));

    const dialog = await screen.findByRole("dialog", { name: "Change name" });

    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(within(dialog).getByText(/Coming soon/)).toBeInTheDocument();
    expect(backend.count("PATCH", "/api/v1/users/me")).toBe(0);
  });

  it("only confirms deleting the account after typing the word, and deletes nothing", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Delete account" }));

    const dialog = await screen.findByRole("alertdialog");
    const confirm = within(dialog).getByRole("button", { name: "Delete account" });

    expect(confirm).toBeDisabled();

    await user.type(within(dialog).getByLabelText("Confirmation"), "DELETE");

    await waitFor(() => expect(confirm).toBeEnabled());

    await user.click(confirm);

    expect(await screen.findByText(/Coming soon/)).toBeInTheDocument();
    expect(backend.count("DELETE", "/api/v1/users/me")).toBe(0);
  });

  it("signs out of all devices as a notice only", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Sign out everywhere" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Sign out everywhere",
      }),
    );

    expect(await screen.findByText(/Coming soon/)).toBeInTheDocument();
    expect(backend.count("POST", "/api/v1/auth/logout")).toBe(0);
  });
});
