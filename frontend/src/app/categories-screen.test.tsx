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
  ai_suggestions: true,
  ai_suggestions_answered: true,
  display_currency: "UAH",
  exclude_transfers: true,
  unconverted: { count: 0, by_currency: [] },
  total_expenses: "500.00",
  total_income: "1000.00",
  net: "500.00",
  expense_count: 2,
  income_count: 1,
  expense_categories: [
    { category_id: "cat-groceries", total: "500.00", percentage: "100", count: 2 },
  ],
  income_categories: [{ category_id: "cat-salary", total: "1000.00", percentage: "100", count: 1 }],
};

const rule = (id: string, key: string) => ({
  id,
  merchant_key: key,
  kind: "expense",
  category_id: "cat-groceries",
});

function setWidth(layout: "mobile" | "tablet" | "desktop") {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width") ? layout === "mobile" : layout === "desktop",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.analyticsSummary = summary;
  backend.merchantRules = [rule("r1", "silpo"), rule("r2", "atb")];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderCategories(language: "en" | "uk" = "en") {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: ["/categories"] }),
    language,
  });

  render(<App instance={instance} />);

  return userEvent.setup({ advanceTimers: () => undefined });
}

describe("categories screen (desktop)", () => {
  it("lists the categories with this month's figures, expenses first", async () => {
    renderCategories();

    const list = await screen.findByRole("region", { name: "Categories" });

    expect(await within(list).findByText("₴500.00")).toBeInTheDocument();

    const names = within(list)
      .getAllByRole("button")
      .map((button) => button.textContent);

    expect(names[0]).toContain("Groceries");
    expect(names[0]).toContain("Built-in · 2 transactions");
    expect(names[0]).toContain("2");
    expect(names[1]).toContain("Salary");
    expect(names[1]).toContain("+₴1,000.00");
    expect(within(list).getByText("December")).toBeInTheDocument();
  });

  it("shows the rules of the selected category and deletes one after confirming", async () => {
    const user = renderCategories();

    const rules = await screen.findByText("silpo");

    expect(rules).toBeInTheDocument();
    expect(screen.getByText("atb")).toBeInTheDocument();

    expect(
      screen.getByText("Deleting a rule does not change categories that are already assigned."),
    ).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Delete rule" })[0] as HTMLElement);
    await user.click(await screen.findByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByText("silpo")).not.toBeInTheDocument());
    expect(screen.getByText("atb")).toBeInTheDocument();
    expect(backend.merchantRules).toHaveLength(1);
  });

  it("adds a rule typed in by the user for the selected category", async () => {
    const user = renderCategories();

    await screen.findByText("silpo");

    const add = screen.getByRole("button", { name: "Add rule" });

    expect(add).toBeDisabled();

    await user.type(screen.getByLabelText("Merchant name"), "Uber trip");
    await user.click(add);

    expect(await screen.findByText("uber")).toBeInTheDocument();

    expect(
      JSON.parse(backend.lastRequest("POST", "/api/v1/merchant-rules")?.body ?? "{}"),
    ).toMatchObject({
      merchant: "Uber trip",
    });

    expect(screen.getByLabelText("Merchant name")).toHaveValue("");
  });

  it("says so when a category has no rules, and switches the detail with the selection", async () => {
    const user = renderCategories();

    await screen.findByText("silpo");
    await user.click(screen.getByRole("button", { name: /Salary/ }));

    expect(
      await screen.findByText(
        "No rules yet. The category is decided by the MCC code or the model.",
      ),
    ).toBeInTheDocument();

    expect(screen.queryByText("silpo")).not.toBeInTheDocument();
  });

  it("creates a category in the dialog and selects it", async () => {
    const user = renderCategories();

    await user.click(await screen.findByRole("button", { name: "+ New category" }));

    const dialog = await screen.findByRole("dialog");

    await user.type(within(dialog).getByLabelText("Name"), "Dog");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("heading", { name: "Dog" })).toBeInTheDocument();
    expect(screen.getByText("Mine · 0 transactions")).toBeInTheDocument();
  });

  it("renames and deletes only a category of one's own", async () => {
    const user = renderCategories();

    await user.click(await screen.findByRole("button", { name: "+ New category" }));
    await user.type(await screen.findByLabelText("Name"), "Dog");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await user.click(await screen.findByRole("button", { name: "Rename" }));
    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "Pets");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("heading", { name: "Pets" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete category" }));
    await user.click(await screen.findByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByRole("heading", { name: "Pets" })).toBeNull());

    await user.click(screen.getByRole("button", { name: /Groceries/ }));

    expect(screen.queryByRole("button", { name: "Rename" })).not.toBeInTheDocument();
  });

  it("explains how a category is chosen and shows the static example", async () => {
    renderCategories();

    expect(
      await screen.findByRole("heading", { name: "How a category is chosen" }),
    ).toBeInTheDocument();

    expect(screen.getByText("Always use “Groceries” for “Silpo”?")).toBeInTheDocument();
  });

  it("offers to create the first category when there are none", async () => {
    backend = fakeBackend();
    backend.hasRefreshCookie = true;
    backend.analyticsSummary = summary;

    const original = backend.fetch;

    backend.fetch = (input, init) =>
      input.endsWith("/api/v1/categories") && (init?.method ?? "GET") === "GET"
        ? Promise.resolve(
            new Response(JSON.stringify({ categories: [] }), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
          )
        : original(input, init);

    renderCategories();

    expect(await screen.findByText("No categories yet")).toBeInTheDocument();
  });

  it("is available in Ukrainian", async () => {
    renderCategories("uk");

    expect(await screen.findByRole("heading", { name: "Категорії" })).toBeInTheDocument();
    expect(await screen.findByText("Системна · 2 транзакції")).toBeInTheDocument();
  });
});

describe("categories screen (mobile)", () => {
  beforeEach(() => setWidth("mobile"));

  it("opens a category's detail and goes back", async () => {
    const user = renderCategories();

    const row = await screen.findByRole("button", { name: /Groceries/ });

    expect(row).toHaveTextContent("2 transactions · 2 rules");

    await user.click(row);

    expect(await screen.findByRole("heading", { name: "Groceries" })).toBeInTheDocument();
    expect(screen.getByText("silpo")).toBeInTheDocument();
    expect(screen.getByText("2 transactions · 100% of expenses")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to categories" }));

    expect(await screen.findByRole("heading", { name: "Categories" })).toBeInTheDocument();
  });

  it("has a round new-category button", async () => {
    renderCategories();

    expect(await screen.findByRole("button", { name: "New category" })).toBeInTheDocument();
  });
});
