import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend } from "../test/fake-backend.ts";
import { THEME_STORAGE_KEY } from "../theme/theme.ts";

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

async function openEmailDialog(user: ReturnType<typeof renderApp>) {
  const row = (await screen.findByText("Email")).closest("div.flex") as HTMLElement;

  await user.click(within(row).getByRole("button", { name: "Change" }));

  return screen.findByRole("dialog", { name: "Change email" });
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

  it("saves a new name, shows it in the row and clears it again with an empty field", async () => {
    const user = renderApp();

    const row = (await screen.findByText("Name")).closest("div.flex") as HTMLElement;

    await user.click(within(row).getByRole("button", { name: "Change" }));

    const dialog = await screen.findByRole("dialog", { name: "Change name" });

    await user.type(within(dialog).getByLabelText("Name"), "  Nick N.  ");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(JSON.parse(backend.lastRequest("PATCH", "/api/v1/users/me")?.body ?? "{}")).toEqual({
      name: "Nick N.",
    });

    expect((await screen.findAllByText("Nick N.")).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Name saved.")).toBeInTheDocument();

    await user.click(within(row).getByRole("button", { name: "Change" }));
    await user.clear(within(await screen.findByRole("dialog")).getByLabelText("Name"));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(JSON.parse(backend.lastRequest("PATCH", "/api/v1/users/me")?.body ?? "{}")).toEqual({
      name: null,
    });
  });

  it("says that a new e-mail waits for confirmation", async () => {
    backend.emailNeedsConfirmation = true;

    const user = renderApp();

    const dialog = await openEmailDialog(user);

    await user.type(within(dialog).getByLabelText("Email"), "new@example.com");
    await user.type(within(dialog).getByLabelText("Current password"), "correct horse");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText(/enter the code we sent to it/)).toHaveTextContent(
      "To use new@example.com from now on",
    );

    expect(screen.getByText("nick@example.com")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Code from the letter"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm" }));

    expect(await screen.findByText("new@example.com")).toBeInTheDocument();
    expect(screen.queryByLabelText("Code from the letter")).not.toBeInTheDocument();
  });

  it("cancels a change of e-mail that waits for its code", async () => {
    backend.emailNeedsConfirmation = true;

    const user = renderApp();

    const dialog = await openEmailDialog(user);

    await user.type(within(dialog).getByLabelText("Email"), "new@example.com");
    await user.type(within(dialog).getByLabelText("Current password"), "correct horse");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await user.click(await screen.findByRole("button", { name: "Cancel the change" }));

    await waitFor(() =>
      expect(screen.queryByLabelText("Code from the letter")).not.toBeInTheDocument(),
    );

    expect(backend.count("DELETE", "/api/v1/users/me/email/pending")).toBe(1);
  });

  it("changes the e-mail with the current password", async () => {
    const user = renderApp();

    const dialog = await openEmailDialog(user);

    await user.type(within(dialog).getByLabelText("Email"), "New@Example.com");
    await user.type(within(dialog).getByLabelText("Current password"), "correct horse");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(JSON.parse(backend.lastRequest("POST", "/api/v1/users/me/email")?.body ?? "{}")).toEqual(
      {
        email: "new@example.com",
        current_password: "correct horse",
        language: "en",
      },
    );

    expect(await screen.findByText("new@example.com")).toBeInTheDocument();
    expect(screen.getByText(/Sign in with new@example.com/)).toBeInTheDocument();
  });

  it("explains a wrong password and a taken address on their fields, and keeps the dialog open", async () => {
    const user = renderApp();

    const dialog = await openEmailDialog(user);

    await user.type(within(dialog).getByLabelText("Email"), "other@example.com");
    await user.type(within(dialog).getByLabelText("Current password"), "wrong");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByText("The password is not correct.")).toBeInTheDocument();

    await user.clear(within(dialog).getByLabelText("Email"));
    await user.clear(within(dialog).getByLabelText("Current password"));
    await user.type(within(dialog).getByLabelText("Email"), backend.takenEmail);
    await user.type(within(dialog).getByLabelText("Current password"), "correct horse");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(
      await within(dialog).findByText("An account with this email already exists"),
    ).toBeInTheDocument();
  });

  it("checks the e-mail and the password before sending", async () => {
    const user = renderApp();

    const dialog = await openEmailDialog(user);

    await user.type(within(dialog).getByLabelText("Email"), "not-an-email");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByText("Enter a valid email address")).toBeInTheDocument();
    expect(within(dialog).getByText("Enter your password")).toBeInTheDocument();
    expect(backend.count("POST", "/api/v1/users/me/email")).toBe(0);
  });

  it("changes the password, stays signed in and says the other devices were signed out", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Change password" }));

    const dialog = await screen.findByRole("dialog", { name: "Change password" });

    await user.type(within(dialog).getByLabelText("Current password"), "correct horse");
    await user.type(within(dialog).getByLabelText("New password"), "another horse staple");

    await user.type(
      within(dialog).getByLabelText("Repeat the new password"),
      "another horse staple",
    );

    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    expect(
      JSON.parse(backend.lastRequest("POST", "/api/v1/auth/change-password")?.body ?? "{}"),
    ).toEqual({ current_password: "correct horse", new_password: "another horse staple" });

    expect(await screen.findByText(/All other devices were signed out/)).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "$ USD" }));
    expect(screen.getByLabelText("Show in")).toHaveValue("USD");
  });

  it("does not send a password that is too short or not repeated", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Change password" }));

    const dialog = await screen.findByRole("dialog", { name: "Change password" });

    await user.type(within(dialog).getByLabelText("Current password"), "correct horse");
    await user.type(within(dialog).getByLabelText("New password"), "short");
    await user.type(within(dialog).getByLabelText("Repeat the new password"), "different");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByText("Use at least 8 characters")).toBeInTheDocument();
    expect(within(dialog).getByText("Passwords do not match")).toBeInTheDocument();
    expect(backend.count("POST", "/api/v1/auth/change-password")).toBe(0);
  });

  it("shows a wrong current password on its field", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Change password" }));

    const dialog = await screen.findByRole("dialog", { name: "Change password" });

    await user.type(within(dialog).getByLabelText("Current password"), "wrong");
    await user.type(within(dialog).getByLabelText("New password"), "another horse staple");

    await user.type(
      within(dialog).getByLabelText("Repeat the new password"),
      "another horse staple",
    );

    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await within(dialog).findByText("The password is not correct.")).toBeInTheDocument();
  });

  it("signs out of all devices and returns to the login screen", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Sign out everywhere" }));

    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Sign out everywhere",
      }),
    );

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(backend.count("POST", "/api/v1/auth/logout-all")).toBe(1);
    expect(backend.hasRefreshCookie).toBe(false);
  });

  it("saves all data as a JSON file", async () => {
    const created: Blob[] = [];

    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: (blob: Blob) => {
        created.push(blob);

        return "blob:test";
      },
      revokeObjectURL: () => undefined,
    });

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Export" }));

    expect(
      await screen.findByText(/Saved as expense-tracking-export-\d{4}-\d{2}-\d{2}\.json/),
    ).toBeInTheDocument();

    expect(backend.count("GET", "/api/v1/users/me/export")).toBe(1);
    expect(click).toHaveBeenCalledOnce();
    expect(created).toHaveLength(1);
    expect(created[0]?.type).toBe("application/json");

    click.mockRestore();
  });

  it("deletes the account only with the password and the typed word, then leaves", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Delete account" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete account?" });

    const confirm = within(dialog).getByRole("button", { name: "Delete account" });

    expect(confirm).toBeDisabled();

    await user.type(within(dialog).getByLabelText("Confirmation"), "DELETE");

    expect(confirm).toBeDisabled();

    await user.type(within(dialog).getByLabelText("Current password"), "correct horse");

    await waitFor(() => expect(confirm).toBeEnabled());

    await user.click(confirm);

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();

    expect(JSON.parse(backend.lastRequest("DELETE", "/api/v1/users/me")?.body ?? "{}")).toEqual({
      current_password: "correct horse",
    });

    expect(backend.accountDeleted).toBe(true);
  });

  it("keeps the account and says so when the password is wrong", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Delete account" }));

    const dialog = await screen.findByRole("dialog", { name: "Delete account?" });

    await user.type(within(dialog).getByLabelText("Confirmation"), "DELETE");
    await user.type(within(dialog).getByLabelText("Current password"), "wrong");
    await user.click(within(dialog).getByRole("button", { name: "Delete account" }));

    expect(await within(dialog).findByText("The password is not correct.")).toBeInTheDocument();
    expect(backend.accountDeleted).toBe(false);
    expect(screen.getByRole("dialog", { name: "Delete account?" })).toBeInTheDocument();
  });
});
