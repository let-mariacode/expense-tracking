import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeBackend } from "../test/fake-backend.ts";
import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

const summary = {
  from: "2026-12-01",
  to: "2026-12-15",
  timezone: "Europe/Kyiv",
  display_currency: "UAH",
  exclude_transfers: true,
  unconverted: { count: 0, by_currency: [] },
  total_expenses: "705.00",
  total_income: "1000.00",
  net: "295.00",
  expense_count: 3,
  income_count: 1,
  expense_categories: [
    { category_id: "cat-groceries", total: "500.00", percentage: "70.92", count: 2 },
    { category_id: null, total: "205.00", percentage: "29.08", count: 1 },
  ],
  income_categories: [
    { category_id: "cat-salary", total: "1000.00", percentage: "100.00", count: 1 },
  ],
};

const trends = {
  from: "2026-12-01",
  to: "2026-12-15",
  interval: "day",
  timezone: "Europe/Kyiv",
  display_currency: "UAH",
  exclude_transfers: true,
  unconverted: { count: 0, by_currency: [] },
  series: [
    { period: "2026-12-01", expenses: "500.00", income: "0.00", net: "-500.00" },
    { period: "2026-12-02", expenses: "205.00", income: "1000.00", net: "795.00" },
  ],
};

beforeEach(() => {
  localStorage.clear();

  // 15 December 2026, 12:00 in Kyiv. Only the clock is fake, so promises and timers still run.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.analyticsSummary = summary;
  backend.analyticsTrends = trends;
});

afterEach(() => {
  vi.useRealTimers();
});

function renderApp(path = "/analytics") {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup({ advanceTimers: () => undefined });
}

const lastQuery = (kind: "summary" | "trends") =>
  backend.requests
    .filter((request) => request.path.startsWith(`/api/v1/analytics/${kind}`))
    .map((request) => Object.fromEntries(new URL(request.path, "http://test").searchParams))
    .at(-1);

describe("analytics page", () => {
  it("shows this month, in the display currency, with transfers left out", async () => {
    renderApp();

    expect(await screen.findByRole("heading", { name: "Analytics" })).toBeInTheDocument();
    expect(await screen.findByText(/705\.00/)).toBeInTheDocument();

    expect(lastQuery("summary")).toEqual({
      from: "2026-12-01",
      to: "2026-12-15",
      display_currency: "UAH",
      exclude_transfers: "true",
    });

    expect(lastQuery("trends")).toMatchObject({ interval: "day", from: "2026-12-01" });
  });

  it("shows totals, category shares and the trend", async () => {
    renderApp();

    const expenses = (await screen.findByText("Expenses", { selector: "dt" })).closest("div");

    expect(expenses).toHaveTextContent(/705\.00/);
    expect(screen.getByText("Income", { selector: "dt" }).closest("div")).toHaveTextContent(
      /1,000\.00/,
    );
    expect(screen.getByText("Net", { selector: "dt" }).closest("div")).toHaveTextContent(
      /\+.*295\.00/,
    );

    const byCategory = (
      await screen.findByRole("heading", { name: "Expenses by category" })
    ).closest("[data-slot=card]") as HTMLElement;

    expect(within(byCategory).getByText("Groceries")).toBeInTheDocument();
    expect(within(byCategory).getByText("70.92%")).toBeInTheDocument();
    expect(within(byCategory).getByText("Uncategorized")).toBeInTheDocument();
    expect(within(byCategory).getByText("29.08%")).toBeInTheDocument();

    const income = screen
      .getByRole("heading", { name: "Income by category" })
      .closest("[data-slot=card]") as HTMLElement;

    expect(within(income).getByText("Salary")).toBeInTheDocument();

    // The chart's numbers are also available as a table.
    const table = await screen.findByRole("table");

    expect(within(table).getByText(/Dec 1/)).toBeInTheDocument();
    expect(within(table).getAllByText(/500\.00/)[0]).toBeInTheDocument();
  });

  it("asks again when transfers are included", async () => {
    const user = renderApp();

    await screen.findByText(/705\.00/);

    await user.click(screen.getByLabelText("Leave out transfers between my wallets"));

    await waitFor(() => expect(lastQuery("summary")).toMatchObject({ exclude_transfers: "false" }));
    expect(lastQuery("trends")).toMatchObject({ exclude_transfers: "false" });
  });

  it("switches period with the presets", async () => {
    const user = renderApp();

    await screen.findByText(/705\.00/);

    await user.click(screen.getByRole("button", { name: "Last month" }));

    await waitFor(() =>
      expect(lastQuery("summary")).toMatchObject({ from: "2026-11-01", to: "2026-11-30" }),
    );

    await user.click(screen.getByRole("button", { name: "This year" }));

    await waitFor(() =>
      expect(lastQuery("trends")).toMatchObject({
        from: "2026-01-01",
        to: "2026-12-15",
        interval: "month",
      }),
    );

    expect(screen.getByRole("button", { name: "This year" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("falls back to months when the range is too long for one point per day", async () => {
    const user = renderApp();

    await screen.findByText(/705\.00/);

    const from = screen.getByLabelText("From");

    await user.clear(from);
    await user.type(from, "2025-01-01");

    await waitFor(() =>
      expect(lastQuery("trends")).toMatchObject({ from: "2025-01-01", interval: "month" }),
    );

    expect(screen.getByText(/limited to 366 days/)).toBeInTheDocument();
  });

  it("uses the display currency chosen on the profile page", async () => {
    const user = renderApp("/profile");

    await screen.findByRole("option", { name: "USD" });

    await user.selectOptions(screen.getByLabelText("Show in"), "USD");
    await user.click(screen.getByRole("link", { name: "Analytics" }));

    await waitFor(() => expect(lastQuery("summary")).toMatchObject({ display_currency: "USD" }));
  });

  it("does not ask for a range that cannot be valid", async () => {
    const user = renderApp();

    await screen.findByText(/705\.00/);

    const before = backend.requests.length;
    const to = screen.getByLabelText("To");

    await user.clear(to);
    await user.type(to, "2026-11-01");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The start date is after the end date.",
    );

    expect(
      backend.requests
        .slice(before)
        .filter(
          (request) =>
            request.path.includes("/analytics/") && request.path.includes("to=2026-11-01"),
        ),
    ).toHaveLength(0);
  });

  it("says plainly which transactions are not counted", async () => {
    backend.analyticsSummary = {
      ...summary,
      unconverted: {
        count: 3,
        by_currency: [{ currency: "USD", count: 3, reason: "not_published" }],
      },
    };

    renderApp();

    const notice = await screen.findByText("Transactions not included in these totals: 3");

    expect(notice.closest("output")).toHaveTextContent("USD: 3");
    expect(notice.closest("output")).toHaveTextContent(/another day's rate/);
  });

  it("shows an empty state for a period without transactions", async () => {
    backend.analyticsSummary = {
      ...summary,
      total_expenses: "0.00",
      total_income: "0.00",
      net: "0.00",
      expense_count: 0,
      income_count: 0,
      expense_categories: [],
      income_categories: [],
    };

    renderApp();

    expect(await screen.findByText("No transactions in this period.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("offers a retry when loading fails", async () => {
    backend.analyticsSummary = null;

    renderApp();

    expect(await screen.findByText(/Could not load analytics/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("is reachable from the navigation", async () => {
    const user = renderApp("/transactions");

    await user.click(await screen.findByRole("link", { name: "Analytics" }));

    expect(await screen.findByRole("heading", { name: "Analytics" })).toBeInTheDocument();
  });
});
