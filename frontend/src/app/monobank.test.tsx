import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { monobankPolling } from "../features/monobank/queries.ts";
import { fakeBackend } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  localStorage.clear();

  monobankPolling.intervalMs = 10;

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
});

function renderMonobank() {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: ["/monobank"] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup();
}

describe("Monobank page", () => {
  it("connects with the chosen history, lists the accounts and forgets the token", async () => {
    const user = renderMonobank();

    await user.type(await screen.findByLabelText("Monobank token"), "fake-token");
    await user.selectOptions(screen.getByLabelText("History to load"), "3");
    await user.click(screen.getByRole("button", { name: "Connect and find accounts" }));

    expect(await screen.findByText("Monobank black *1234")).toBeInTheDocument();
    expect(await screen.findByText(/Last synchronized/)).toBeInTheDocument();
    expect(screen.getByText("→ Monobank black *1234")).toBeInTheDocument();
    expect(screen.queryByLabelText("Monobank token")).not.toBeInTheDocument();

    expect(
      JSON.parse(backend.lastRequest("POST", "/api/v1/integrations/monobank")?.body ?? ""),
    ).toEqual({ token: "fake-token", history_months: 3 });

    expect(JSON.stringify(localStorage)).not.toContain("fake-token");
  });

  it("shows a toast when the synchronization finishes and lets it be dismissed", async () => {
    const user = renderMonobank();

    await user.type(await screen.findByLabelText("Monobank token"), "fake-token");
    await user.click(screen.getByRole("button", { name: "Connect and find accounts" }));

    expect(await screen.findByText("Sync finished")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(screen.queryByText("Sync finished")).not.toBeInTheDocument();
  });

  it("counts accounts and down to the next request, and reports a failed attempt", async () => {
    const row = {
      wallet_id: "a",
      wallet_name: "Monobank black *1234",
      currency: "UAH",
      bank_balance: "1.00",
      credit_limit: "0.00",
      history_from: "2026-12-01T00:00:00.000Z",
      last_synced_at: "2026-12-07T09:00:00.000Z",
      syncing: true,
      loading_history: false,
      history_progress: null,
      archived: false,
      error_code: null,
    };

    backend.monobankConnected = true;
    backend.monobankNextStatementAt = new Date(Date.now() + 45_000).toISOString();
    backend.monobankAccounts = [row, { ...row, wallet_id: "b", syncing: false }];

    renderMonobank();

    expect(await screen.findByText("1 of 2 accounts updated")).toBeInTheDocument();
    expect(await screen.findByText(/Next request to Monobank in 4[0-9] s/)).toBeInTheDocument();

    backend.monobankAccounts = [{ ...row, error_code: "unavailable" }];

    expect(await screen.findByText("Sync failed")).toBeInTheDocument();
  });

  it("explains a refused token and clears the field", async () => {
    const user = renderMonobank();

    const field = await screen.findByLabelText("Monobank token");

    await user.type(field, "wrong");
    await user.click(screen.getByRole("button", { name: "Connect and find accounts" }));

    expect(
      await screen.findByText(
        "Monobank did not accept the token. Check that you copied it in full and try again.",
      ),
    ).toBeInTheDocument();

    expect(field).toHaveValue("");
  });

  it("synchronizes and disconnects after asking", async () => {
    const user = renderMonobank();

    await user.type(await screen.findByLabelText("Monobank token"), "fake-token");
    await user.click(screen.getByRole("button", { name: "Connect and find accounts" }));
    await user.click(await screen.findByRole("button", { name: "Synchronize now" }));

    expect(backend.count("POST", "/api/v1/integrations/monobank/sync")).toBe(1);

    expect(await screen.findByRole("button", { name: /Synchronize in [0-9]+ s/ })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(backend.count("DELETE", "/api/v1/integrations/monobank")).toBe(0);

    const dialog = await screen.findByRole("alertdialog");

    await user.click(within(dialog).getByRole("button", { name: "Disconnect" }));

    expect(await screen.findByLabelText("Monobank token")).toBeInTheDocument();
  });

  it("asks for 12 months of history by default", async () => {
    const user = renderMonobank();

    await user.type(await screen.findByLabelText("Monobank token"), "fake-token");
    await user.click(screen.getByRole("button", { name: "Connect and find accounts" }));

    await screen.findByText("Monobank black *1234");

    expect(
      JSON.parse(backend.lastRequest("POST", "/api/v1/integrations/monobank")?.body ?? ""),
    ).toEqual({ token: "fake-token", history_months: 12 });
  });

  it("explains what will happen before connecting", async () => {
    renderMonobank();

    expect(await screen.findByRole("heading", { name: "What will happen" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Connect Monobank" })).toBeInTheDocument();
  });

  it("shows the status, the balances and that webhooks are off", async () => {
    backend.monobankConnected = true;

    renderMonobank();

    expect(await screen.findByText(/Connected/)).toBeInTheDocument();

    expect(
      screen.getByText("The token is stored encrypted and is never shown again."),
    ).toBeInTheDocument();

    expect(screen.getByText("Instant updates (webhook)")).toBeInTheDocument();
    expect(screen.getByText("Off")).toBeInTheDocument();
    expect(screen.getByText("₴25,400.00")).toBeInTheDocument();
  });

  it("shows the progress bar while history loads", async () => {
    backend.monobankConnected = true;

    backend.monobankAccounts = [
      {
        wallet_id: "w1",
        wallet_name: "Black",
        currency: "UAH",
        bank_balance: "1.00",
        credit_limit: "0.00",
        history_from: "2026-06-01T00:00:00.000Z",
        last_synced_at: "2026-12-07T09:01:00.000Z",
        syncing: false,
        loading_history: true,
        archived: false,
        error_code: null,
      },
    ];

    renderMonobank();

    expect(await screen.findByRole("heading", { name: "Loading history" })).toBeInTheDocument();
  });

  it("says when the server has no Monobank", async () => {
    backend.monobankAvailable = false;
    renderMonobank();

    expect(await screen.findByText(/not set up on this server/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Monobank token")).not.toBeInTheDocument();
  });
});
