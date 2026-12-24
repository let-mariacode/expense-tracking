import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend, testUser } from "../test/fake-backend.ts";

import { App, createAppInstance, type AppInstance } from "./App.tsx";
import { safeRedirect } from "./session.ts";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  backend = fakeBackend();
});

function renderApp(path: string): AppInstance {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
  });

  render(<App instance={instance} />);

  return instance;
}

async function logIn(password = "correct horse") {
  const user = userEvent.setup();

  await user.type(await screen.findByLabelText("Email"), testUser.email);
  await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Log in" }));

  return user;
}

describe("route guards and session restore", () => {
  it("sends a visitor without a session to the login page", async () => {
    const { router } = renderApp("/profile");

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
    expect(router.state.location.search).toEqual({ redirect: "/profile" });
    expect(backend.count("POST", "/api/v1/auth/refresh")).toBe(1);
  });

  it("restores the session from the refresh cookie on page load", async () => {
    backend.hasRefreshCookie = true;

    renderApp("/profile");

    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(await screen.findAllByText(testUser.email)).not.toHaveLength(0);
  });

  it("sends a signed-in user away from the login page", async () => {
    backend.hasRefreshCookie = true;

    const { router } = renderApp("/login");

    expect(await screen.findByRole("heading", { name: /^Good day/ })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/");
  });

  it("shows a not-found page without navigation to a visitor", async () => {
    renderApp("/nope");

    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it.each(["/nope", "/transactions/nope"])(
    "shows the not-found page inside one app shell at %s",
    async (path) => {
      backend.hasRefreshCookie = true;

      renderApp(path);

      expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
      expect(screen.getAllByRole("navigation")).toHaveLength(1);
    },
  );

  it("goes home from a directly opened unknown path with the Back button", async () => {
    backend.hasRefreshCookie = true;

    const { router } = renderApp("/nope");

    await userEvent.click(await screen.findByRole("button", { name: "Back" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });

  it("goes back to the previous page with the Back button", async () => {
    backend.hasRefreshCookie = true;

    const { router } = renderApp("/profile");

    await screen.findByRole("heading", { name: "Settings" });
    await act(() => router.navigate({ href: "/nope" }));
    await userEvent.click(await screen.findByRole("button", { name: "Back" }));

    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
  });
});

describe("login", () => {
  it("logs in and returns to the requested page", async () => {
    const { router } = renderApp("/profile");

    await logIn();

    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/profile");
  });

  it("shows the server's message for wrong credentials", async () => {
    renderApp("/login");

    await logIn("wrong password");

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
  });

  it("validates the form before sending", async () => {
    renderApp("/login");

    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Log in" }));

    expect(screen.getByText("Enter a valid email address")).toBeInTheDocument();
    expect(screen.getByText("Enter your password")).toBeInTheDocument();
    expect(backend.count("POST", "/api/v1/auth/login")).toBe(0);
  });

  it("ignores redirect targets outside the app", async () => {
    const { router } = renderApp("/login?redirect=https%3A%2F%2Fevil.example");

    await logIn();

    await screen.findByRole("heading", { name: /^Good day/ });

    expect(router.state.location.href).toBe("/");
  });

  it("explains when the server cannot be reached", async () => {
    renderApp("/login");

    await screen.findByRole("heading", { name: "Log in" });
    backend.down = true;

    await logIn();

    expect(await screen.findByRole("alert")).toHaveTextContent("No connection to the server");
  });
});

async function fillRegistration(
  email: string,
  password: string,
  currency?: string,
  repeat: string = password,
) {
  const user = userEvent.setup();

  await user.type(await screen.findByLabelText("Email"), email);
  await user.type(screen.getByLabelText("Password"), password);
  await user.type(screen.getByLabelText("Repeat password"), repeat);

  if (currency) {
    await waitFor(() => expect(screen.getByLabelText("Base currency")).toBeEnabled());
    await user.selectOptions(screen.getByLabelText("Base currency"), currency);
  }

  await user.click(screen.getByRole("button", { name: "Create account" }));
}

describe("registration", () => {
  it("creates an account with the chosen base currency", async () => {
    const { router } = renderApp("/register");

    await fillRegistration("new@example.com", "long enough password", "EUR");

    expect(
      await screen.findByRole("heading", { name: "Create your first wallet" }),
    ).toBeInTheDocument();

    expect(router.state.location.pathname).toBe("/welcome");

    expect(JSON.parse(backend.lastRequest("POST", "/api/v1/auth/register")?.body ?? "")).toEqual({
      email: "new@example.com",
      password: "long enough password",
      base_currency: "EUR",
      language: "en",
    });
  });

  it("defaults the base currency to UAH", async () => {
    renderApp("/register");

    await waitFor(() => expect(screen.getByLabelText("Base currency")).toHaveValue("UAH"));
  });

  it("rejects a short password before sending", async () => {
    renderApp("/register");

    await fillRegistration("new@example.com", "short");

    expect(await screen.findByText("Use at least 8 characters")).toBeInTheDocument();
    expect(backend.count("POST", "/api/v1/auth/register")).toBe(0);
  });

  it("reports a taken email", async () => {
    renderApp("/register");

    await fillRegistration(testUser.email, "long enough password");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "An account with this email already exists",
    );
  });
});

describe("profile", () => {
  it("changes the base currency", async () => {
    backend.hasRefreshCookie = true;

    let release: (() => void) | undefined;

    backend.holdUpdates = new Promise<void>((resolve) => {
      release = resolve;
    });

    renderApp("/profile");

    const user = userEvent.setup();

    const select = await screen.findByLabelText("Currency");

    const form = select.closest("form");

    if (!form) throw new Error("No form around the currency select");

    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveValue("UAH");
    expect(within(form).getByRole("button", { name: "Save" })).toBeDisabled();

    await user.selectOptions(select, "USD");
    await user.click(within(form).getByRole("button", { name: "Save" }));

    expect(await within(form).findByRole("button", { name: "Saving…" })).toBeDisabled();

    act(() => release?.());

    expect(await screen.findByText("Base currency updated to USD.")).toBeInTheDocument();

    expect(JSON.parse(backend.lastRequest("PATCH", "/api/v1/users/me")?.body ?? "")).toEqual({
      base_currency: "USD",
    });
  });

  it("shows an error with a retry when the profile cannot be loaded", async () => {
    backend.hasRefreshCookie = true;
    backend.malformedMe = true;

    renderApp("/profile");

    expect(await screen.findByText(/Could not load your profile/)).toBeInTheDocument();

    backend.malformedMe = false;
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
  });

  it("returns to login when the session expires", async () => {
    backend.hasRefreshCookie = true;

    const { router } = renderApp("/profile");
    const user = userEvent.setup();

    const select = await screen.findByLabelText("Currency");

    const form = select.closest("form");

    if (!form) throw new Error("No form around the currency select");

    await waitFor(() => expect(select).toBeEnabled());

    backend.expireAccessToken();
    backend.hasRefreshCookie = false;

    await user.selectOptions(select, "EUR");
    await user.click(within(form).getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/login");
  });
});

describe("logout", () => {
  it("shows language, theme, display currency and log out on the settings page", async () => {
    backend.hasRefreshCookie = true;

    renderApp("/profile");

    expect(await screen.findByRole("radio", { name: "Українська" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Light" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Auto" })).toBeInTheDocument();
    expect(screen.getByLabelText("Show in")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
  });

  it("revokes the session and protects the app again", async () => {
    backend.hasRefreshCookie = true;

    const { router } = renderApp("/profile");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Log out" }));

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(backend.count("POST", "/api/v1/auth/logout")).toBe(1);
    expect(backend.hasRefreshCookie).toBe(false);

    await act(() => router.navigate({ to: "/profile" }));

    expect(router.state.location.pathname).toBe("/login");
  });
});

describe("safeRedirect", () => {
  it.each([
    [undefined, "/"],
    ["/profile", "/profile"],
    ["/profile?tab=1", "/profile?tab=1"],
    ["https://evil.example", "/"],
    ["//evil.example", "/"],
    ["/\\evil.example", "/"],
    ["javascript:alert(1)", "/"],
  ])("maps %s to %s", (target, expected) => {
    expect(safeRedirect(target)).toBe(expected);
  });
});

describe("language", () => {
  it("switches the UI to Ukrainian and remembers the choice", async () => {
    renderApp("/login");

    const user = userEvent.setup();

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "Українська" }));

    expect(await screen.findByRole("heading", { name: "Вхід" })).toBeInTheDocument();
    expect(screen.getByLabelText("Електронна пошта")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Увійти" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("uk");
    expect(localStorage.getItem("expense-tracking.language")).toBe("uk");

    cleanup();
    renderApp("/login");

    expect(await screen.findByRole("heading", { name: "Вхід" })).toBeInTheDocument();
  });

  it("shows API errors translated by error code", async () => {
    localStorage.setItem("expense-tracking.language", "uk");
    renderApp("/login");

    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("Електронна пошта"), testUser.email);
    await user.type(screen.getByLabelText("Пароль"), "wrong password");
    await user.click(screen.getByRole("button", { name: "Увійти" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Неправильна електронна пошта або пароль",
    );
  });

  it("translates client-side validation messages", async () => {
    localStorage.setItem("expense-tracking.language", "uk");
    renderApp("/login");

    await userEvent.setup().click(await screen.findByRole("button", { name: "Увійти" }));

    expect(screen.getByText("Введіть дійсну адресу електронної пошти")).toBeInTheDocument();
    expect(screen.getByText("Введіть пароль")).toBeInTheDocument();
  });

  it("names currencies in the app language and renames them on switch", async () => {
    renderApp("/register");

    const user = userEvent.setup();

    const select = await screen.findByLabelText("Base currency");

    await waitFor(() => expect(select).toBeEnabled());

    expect(screen.getByRole("option", { name: "UAH — Ukrainian Hryvnia" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Українська" }));

    expect(
      await screen.findByRole("option", { name: "UAH — українська гривня" }),
    ).toBeInTheDocument();

    expect(screen.getByLabelText("Базова валюта")).toHaveValue("UAH");
  });

  it("offers the switcher in the signed-in layout too", async () => {
    backend.hasRefreshCookie = true;
    renderApp("/profile");

    const user = userEvent.setup();

    await user.click(await screen.findByRole("radio", { name: "Українська" }));

    expect(await screen.findByRole("heading", { name: "Налаштування" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Вийти" })).toBeInTheDocument();
  });
});

describe("profile time zone", () => {
  it("offers Europe/Kyiv where the browser still lists Europe/Kiev", async () => {
    const listed = vi
      .spyOn(Intl, "supportedValuesOf")
      .mockReturnValue(["Europe/Kiev", "Europe/Warsaw"]);

    backend.hasRefreshCookie = true;

    renderApp("/profile");

    const select = await screen.findByLabelText("Time zone");

    const user = userEvent.setup();

    await user.selectOptions(select, "Europe/Warsaw");

    const form = select.closest("form");

    if (!form) throw new Error("No form around the time zone select");

    await user.click(within(form).getByRole("button", { name: "Save" }));
    await screen.findByText("Time zone updated to Europe/Warsaw.");

    const offered = within(select)
      .getAllByRole("option")
      .map((option) => option.textContent);

    expect(offered).toEqual(["Europe/Kyiv", "Europe/Warsaw", "UTC"]);

    listed.mockRestore();
  });

  it("shows the saved time zone and saves another one", async () => {
    backend.hasRefreshCookie = true;

    renderApp("/profile");

    const select = await screen.findByLabelText("Time zone");

    expect(select).toHaveValue("Europe/Kyiv");

    const form = select.closest("form");

    if (!form) throw new Error("No form around the time zone select");

    const save = within(form).getByRole("button", { name: "Save" });

    expect(save).toBeDisabled();

    const user = userEvent.setup();

    await user.selectOptions(select, "Europe/Warsaw");
    await user.click(save);

    expect(await screen.findByText("Time zone updated to Europe/Warsaw.")).toBeInTheDocument();

    expect(backend.lastRequest("PATCH", "/api/v1/users/me")?.body).toBe(
      JSON.stringify({ timezone: "Europe/Warsaw" }),
    );
  });
});
