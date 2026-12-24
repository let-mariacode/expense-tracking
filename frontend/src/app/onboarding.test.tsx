import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { fakeBackend, testUser, testWallet } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  localStorage.clear();

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
});

function renderApp(path: string, language: "en" | "uk" = "en") {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
    language,
  });

  render(<App instance={instance} />);

  return { router: instance.router, user: userEvent.setup() };
}

describe("onboarding", () => {
  it("creates a real wallet, offers the three ways to add transactions, then opens the app", async () => {
    const { router, user } = renderApp("/welcome");

    await user.type(await screen.findByLabelText("Name"), "Main card");
    await user.clear(screen.getByLabelText("Current balance"));
    await user.type(screen.getByLabelText("Current balance"), "1500,50");
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(
      await screen.findByRole("heading", { name: "How will you add transactions?" }),
    ).toBeVisible();

    const body = JSON.parse(backend.lastRequest("POST", "/api/v1/wallets")?.body ?? "");

    expect(body).toMatchObject({ name: "Main card", currency: "UAH", initial_balance: "1500.50" });
    expect(backend.count("POST", "/api/v1/wallets")).toBe(1);

    const monobank = screen.getByRole("button", { name: /Monobank/ });

    await user.click(monobank);

    expect(monobank).toHaveAttribute("aria-pressed", "true");

    expect(screen.getByRole("button", { name: /Manually/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByRole("heading", { name: "All set" })).toBeVisible();
    expect(screen.getByText(/Wallet “Main card” has been created/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Go to the app" }));

    expect(await screen.findByRole("heading", { name: /^Good day/ })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    expect(localStorage.getItem(`expense-tracking.onboarding.done.${testUser.id}`)).toBe("1");

    expect(localStorage.getItem(`expense-tracking.onboarding.methods.${testUser.id}`)).toBe(
      "monobank",
    );
  });

  it("going back does not create a second wallet", async () => {
    const { user } = renderApp("/welcome");

    await user.type(await screen.findByLabelText("Name"), "Main card");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByRole("heading", { name: "How will you add transactions?" });
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(
      await screen.findByRole("heading", { name: "How will you add transactions?" }),
    ).toBeVisible();

    expect(backend.count("POST", "/api/v1/wallets")).toBe(1);
  });

  it("asks for a name before sending anything", async () => {
    const { user } = renderApp("/welcome");

    await user.click(await screen.findByRole("button", { name: "Next" }));

    expect(await screen.findByText("Enter a name")).toBeVisible();
    expect(backend.count("POST", "/api/v1/wallets")).toBe(0);
  });

  it("sends a user who already has a wallet to the app", async () => {
    backend.wallets = [testWallet];

    const { router } = renderApp("/welcome");

    expect(await screen.findByRole("heading", { name: /^Good day/ })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
  });

  it("sends a user who finished it to the app", async () => {
    localStorage.setItem(`expense-tracking.onboarding.done.${testUser.id}`, "1");

    const { router } = renderApp("/welcome");

    expect(await screen.findByRole("heading", { name: /^Good day/ })).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
  });

  it("is only for signed-in users", async () => {
    backend.hasRefreshCookie = false;

    const { router } = renderApp("/welcome");

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/login");
  });

  it("is available in Ukrainian", async () => {
    renderApp("/welcome", "uk");

    expect(await screen.findByRole("heading", { name: "Створіть перший гаманець" })).toBeVisible();
  });
});

describe("registration form", () => {
  beforeEach(() => {
    backend.hasRefreshCookie = false;
  });

  it("checks the repeated password before sending", async () => {
    const { user } = renderApp("/register");

    await user.type(await screen.findByLabelText("Email"), "new@example.com");
    await user.type(screen.getByLabelText("Password"), "long enough password");
    await user.type(screen.getByLabelText("Repeat password"), "something else");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("Passwords do not match")).toBeVisible();
    expect(backend.count("POST", "/api/v1/auth/register")).toBe(0);
  });
});

describe("email verification", () => {
  it("reminds about an unconfirmed address and sends the letter again", async () => {
    backend.unverified = true;

    const { user } = renderApp("/transactions");

    await user.click(await screen.findByRole("button", { name: "Send again" }));

    expect(await screen.findByText("Letter sent.")).toBeVisible();
    expect(backend.count("POST", "/api/v1/users/me/email/verification")).toBe(1);
  });

  it("confirms the address by the link of the letter, on a press", async () => {
    const { user } = renderApp("/verify-email#token=good-token");

    const button = await screen.findByRole("button", { name: "Confirm email" });

    expect(backend.count("POST", "/api/v1/auth/verify-email")).toBe(0);

    await user.click(button);

    expect(await screen.findByRole("heading", { name: "Email confirmed" })).toBeVisible();
  });
});

describe("password reset", () => {
  beforeEach(() => {
    backend.hasRefreshCookie = false;
  });

  it("is linked from the login page, sends the request and shows the notice", async () => {
    const { user } = renderApp("/login");

    await user.click(await screen.findByRole("link", { name: "Forgot password?" }));
    await user.type(await screen.findByLabelText("Email"), "someone@example.com");
    await user.click(screen.getByRole("button", { name: "Send link" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "If this address is registered, we have sent a password reset link to it.",
    );

    expect(backend.count("POST", "/api/v1/auth/password-reset")).toBe(1);
  });

  it("promises no letter when the server cannot send mail", async () => {
    backend.mailAvailable = false;

    renderApp("/forgot-password");

    expect(await screen.findByText(/This server cannot send mail/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Send link" })).not.toBeInTheDocument();
  });

  it("sets a new password with the token of the link", async () => {
    const { user } = renderApp("/reset-password#token=good-token");

    await user.type(await screen.findByLabelText("New password"), "a quite new passphrase");
    await user.type(screen.getByLabelText("Repeat password"), "a quite new passphrase");
    await user.click(screen.getByRole("button", { name: "Save password" }));

    expect(await screen.findByRole("heading", { name: "Password changed" })).toBeVisible();

    const sent = backend.requests.find((r) => r.path === "/api/v1/auth/password-reset/confirm");

    expect(JSON.parse(sent?.body ?? "{}")).toEqual({
      token: "good-token",
      new_password: "a quite new passphrase",
    });
  });

  it("says so when the link is no longer valid", async () => {
    const { user } = renderApp("/reset-password#token=old");

    await user.type(await screen.findByLabelText("New password"), "a quite new passphrase");
    await user.type(screen.getByLabelText("Repeat password"), "a quite new passphrase");
    await user.click(screen.getByRole("button", { name: "Save password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("has expired");
  });

  it("rejects an invalid email and goes back to the login", async () => {
    const { user } = renderApp("/forgot-password");

    await user.type(await screen.findByLabelText("Email"), "not-an-email");
    await user.click(screen.getByRole("button", { name: "Send link" }));

    expect(await screen.findByText("Enter a valid email address")).toBeVisible();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Back to log in" }));

    expect(await screen.findByRole("heading", { name: "Log in" })).toBeVisible();
  });
});
