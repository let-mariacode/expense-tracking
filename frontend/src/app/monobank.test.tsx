import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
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

    await user.type(await screen.findByLabelText("Personal token"), "fake-token");
    await user.selectOptions(screen.getByLabelText("History to load"), "3");
    await user.click(screen.getByRole("button", { name: "Connect" }));

    expect(await screen.findByText("Monobank black *1234")).toBeInTheDocument();
    expect(await screen.findByText(/Last synchronized/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Personal token")).not.toBeInTheDocument();
    expect(
      JSON.parse(backend.lastRequest("POST", "/api/v1/integrations/monobank")?.body ?? ""),
    ).toEqual({ token: "fake-token", history_months: 3 });
    expect(JSON.stringify(localStorage)).not.toContain("fake-token");
  });

  it("explains a refused token and clears the field", async () => {
    const user = renderMonobank();
    const field = await screen.findByLabelText("Personal token");

    await user.type(field, "wrong");
    await user.click(screen.getByRole("button", { name: "Connect" }));

    expect(await screen.findByText("Monobank did not accept this token.")).toBeInTheDocument();
    expect(field).toHaveValue("");
  });

  it("synchronizes and disconnects after asking", async () => {
    const user = renderMonobank();

    await user.type(await screen.findByLabelText("Personal token"), "fake-token");
    await user.click(screen.getByRole("button", { name: "Connect" }));
    await user.click(await screen.findByRole("button", { name: "Synchronize now" }));

    expect(backend.count("POST", "/api/v1/integrations/monobank/sync")).toBe(1);

    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(backend.count("DELETE", "/api/v1/integrations/monobank")).toBe(0);
    await user.click(screen.getByRole("button", { name: "Disconnect" }));

    expect(await screen.findByLabelText("Personal token")).toBeInTheDocument();
  });

  it("says when the server has no Monobank", async () => {
    backend.monobankAvailable = false;
    renderMonobank();

    expect(await screen.findByText(/not set up on this server/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Personal token")).not.toBeInTheDocument();
  });
});
