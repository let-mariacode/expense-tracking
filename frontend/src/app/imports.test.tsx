import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { importPolling } from "../features/imports/queries.ts";
import { fakeBackend, testWallet } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  localStorage.clear();

  importPolling.intervalMs = 10;

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.wallets = [testWallet];
});

function renderImports() {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: ["/imports"] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup({ applyAccept: false });
}

const xlsx = (name = "statement.xlsx", size = 100) => {
  const file = new File(["x".repeat(size)], name, {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });

  return file;
};

async function chooseFile(user: ReturnType<typeof userEvent.setup>, file: File) {
  await user.upload(await screen.findByLabelText("Statement file"), file);
}

describe("import page", () => {
  it("is in the main navigation", async () => {
    renderImports();

    const nav = await screen.findByRole("navigation", { name: "Main navigation" });

    expect(within(nav).getByRole("link", { name: "Import" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Import statements" })).toBeInTheDocument();
  });

  it("asks for a wallet first when there is none", async () => {
    backend.wallets = [];

    renderImports();

    expect(await screen.findByText(/Create a wallet first/)).toBeInTheDocument();
  });

  it("does not offer archived wallets", async () => {
    backend.wallets = [testWallet, { ...testWallet, id: "old", name: "Old card", archived: true }];

    renderImports();

    const select = await screen.findByLabelText("Wallet");

    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Mono card · UAH"]);
  });

  it("explains each format and shows the column settings only for the generic one", async () => {
    const user = renderImports();

    expect(
      await screen.findByText(/Excel file \(XLSX\) with the table in columns A to I/),
    ).toBeInTheDocument();

    expect(screen.queryByText("Columns of the file")).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Revolut" }));

    expect(
      screen.getByText(/The PDF has been checked against a real statement/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Other bank" }));

    expect(screen.getByText("Columns of the file")).toBeInTheDocument();
  });

  it("checks the file before uploading", async () => {
    const user = renderImports();

    await user.click(await screen.findByRole("button", { name: "Upload and import" }));

    expect(await screen.findByText("Choose a file to upload.")).toBeInTheDocument();

    await chooseFile(user, new File(["x"], "notes.txt", { type: "text/plain" }));
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    expect(
      await screen.findByText("Only .csv, .xlsx and .pdf files can be imported."),
    ).toBeInTheDocument();

    await chooseFile(user, xlsx("empty.xlsx", 0));
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    expect(await screen.findByText("The file is empty.")).toBeInTheDocument();

    const big = xlsx("big.xlsx");

    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });

    await chooseFile(user, big);
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    expect(await screen.findByText("The file is larger than 10 MB.")).toBeInTheDocument();
    expect(backend.uploads).toBe(0);
  });

  it("uploads the file with the wallet and format, then follows the import to its result", async () => {
    backend.importOutcome = {
      status: "completed",
      total_rows: 5,
      imported_count: 3,
      duplicates_skipped: 2,
      skipped_count: 0,
      error_count: 0,
    };

    const user = renderImports();

    await chooseFile(user, xlsx("november.xlsx"));
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    expect(await screen.findByText("The import is finished.")).toBeInTheDocument();

    const upload = backend.lastRequest("POST", "/api/v1/transactions/import");

    expect(upload?.form).toEqual({
      wallet_id: testWallet.id,
      bank_format: "privatbank",
      file: "file:november.xlsx",
    });

    expect(Object.keys(upload?.form ?? {}).at(-1)).toBe("file");
    expect(upload?.headers["content-type"]).toBeUndefined();

    expect(count("Rows read")).toBe("5");
    expect(count("Imported")).toBe("3");
    expect(count("Already there")).toBe("2");
    expect(count("Errors")).toBe("0");
  });

  it("refreshes wallets and transactions once the import has finished", async () => {
    const user = renderImports();

    await screen.findByLabelText("Statement file");

    const before = backend.requests.filter((r) => r.path.startsWith("/api/v1/wallets")).length;

    await chooseFile(user, xlsx());
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    await screen.findByText("The import is finished.");

    await waitFor(() =>
      expect(
        backend.requests.filter((r) => r.path.startsWith("/api/v1/wallets")).length,
      ).toBeGreaterThan(before),
    );
  });

  it("shows which rows failed and why, with their row numbers", async () => {
    backend.importOutcome = {
      status: "completed",
      total_rows: 3,
      imported_count: 1,
      duplicates_skipped: 0,
      skipped_count: 0,
      error_count: 2,
      errors: [
        { row_number: 8, code: "invalid_date", message: "english text from the server" },
        { row_number: 10, code: "currency_mismatch", message: "The row is in EUR" },
      ],
    };

    const user = renderImports();

    await chooseFile(user, xlsx());
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    const heading = await screen.findByRole("heading", { name: "Rows that could not be imported" });

    const table = within(heading.closest("section") as HTMLElement).getByRole("table");

    const rows = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.textContent);

    expect(rows).toEqual([
      "8The date is missing or not valid.Error",
      "10The row is in a different currency than the wallet.Error",
    ]);

    expect(screen.queryByText("english text from the server")).not.toBeInTheDocument();
  });

  it("warns about possible duplicates from another source without calling them skipped", async () => {
    backend.importOutcome = {
      status: "completed",
      total_rows: 3,
      imported_count: 3,
      duplicates_skipped: 0,
      skipped_count: 0,
      error_count: 0,
      possible_duplicates_count: 3,
      possible_duplicates: [
        {
          transaction_id: "new-1",
          existing_transaction_id: "old-1",
          description: "ATB Market 12",
          existing_description: "Покупка: АТБ",
          occurred_at: "2026-11-03T10:00:00.000Z",
          amount: "-125.50",
          currency: "UAH",
        },
        {
          transaction_id: "new-2",
          existing_transaction_id: "old-2",
          description: "Silpo",
          existing_description: "Покупка: Сільпо",
          occurred_at: "2026-11-03T10:05:00.000Z",
          amount: "-80.00",
          currency: "UAH",
        },
      ],
    };

    const user = renderImports();

    await chooseFile(user, xlsx());
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    const section = (await screen.findByRole("region", {
      name: "3 possible duplicates",
    })) as HTMLElement;

    expect(within(section).getByText(/ATB Market 12/)).toBeInTheDocument();
    expect(within(section).getByText(/Покупка: АТБ/)).toBeInTheDocument();
    expect(within(section).getByText("and 1 more")).toBeInTheDocument();
    expect(within(section).getByText(/Nothing was removed/)).toBeInTheDocument();
  });

  it("shows no warning when there are no possible duplicates", async () => {
    const user = renderImports();

    await chooseFile(user, xlsx());
    await user.click(screen.getByRole("button", { name: "Upload and import" }));
    await screen.findByText("The import is finished.");

    expect(screen.queryByText(/possible duplicate/)).not.toBeInTheDocument();
  });

  it("loads the rest of the errors and the skipped rows on request", async () => {
    backend.importOutcome = {
      status: "completed",
      total_rows: 4,
      imported_count: 0,
      duplicates_skipped: 0,
      skipped_count: 1,
      error_count: 3,
      errors: [{ row_number: 2, code: "invalid_amount", message: "x" }],
      errors_truncated: true,
    };

    const user = renderImports();

    await chooseFile(user, xlsx());
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    await screen.findByText("The import is finished.");

    const id = backend.imports[0]?.id as string;

    backend.importRows[id] = [
      { row_number: 2, status: "error", code: "invalid_amount", message: "x" },
      { row_number: 3, status: "error", code: "invalid_date", message: "x" },
      { row_number: 4, status: "error", code: "zero_amount", message: "x" },
      { row_number: 5, status: "skipped", code: "state_pending", message: "x" },
    ];

    await user.click(screen.getByRole("button", { name: "Show all rows with errors" }));

    expect(await screen.findByText("The date is missing or not valid.")).toBeInTheDocument();
    expect(screen.getByText("The amount is zero.")).toBeInTheDocument();

    await user.click(screen.getByText("Skipped rows"));

    expect(
      await screen.findByText("The payment is still pending. It is imported by a later statement."),
    ).toBeInTheDocument();
  });

  it("says so when everything was already there", async () => {
    backend.importOutcome = {
      status: "completed",
      total_rows: 2,
      imported_count: 0,
      duplicates_skipped: 2,
      skipped_count: 0,
      error_count: 0,
    };

    const user = renderImports();

    await chooseFile(user, xlsx());
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    expect(await screen.findByText(/nothing was added/)).toBeInTheDocument();
  });

  it("shows why an import failed as a whole", async () => {
    backend.importOutcome = {
      status: "failed",
      error: { code: "layout_not_recognized", message: "english text" },
    };

    const user = renderImports();

    await chooseFile(user, xlsx());
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent("Import failed");
    expect(alert).toHaveTextContent("The file does not look like a statement in the chosen format");
  });

  it.each([
    ["pdf_not_supported", 415, "This PDF cannot be imported in the chosen format"],
    ["file_content_mismatch", 415, "The content of the file does not match its type"],
    ["file_too_large", 413, "The file is larger than 10 MB."],
    ["queue_unavailable", 503, "The import could not be started"],
    ["wallet_archived", 409, "This wallet is archived"],
  ])("explains the upload error %s", async (code, status, message) => {
    backend.uploadError = { status, code };

    const user = renderImports();

    await chooseFile(user, xlsx());
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    expect(await screen.findByText(new RegExp(message))).toBeInTheDocument();
  });

  it("sends the column mapping of the generic format", async () => {
    const user = renderImports();

    await user.click(await screen.findByRole("radio", { name: "Other bank" }));

    await chooseFile(user, new File(["a,b"], "bank.csv", { type: "text/csv" }));

    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    expect(await screen.findByText("Name the date column.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Date column"), "When");
    await user.selectOptions(screen.getByLabelText("Date format"), "DD.MM.YYYY");
    await user.type(screen.getByLabelText("Description column (optional)"), "What");
    await user.type(screen.getByLabelText("Amount column"), "3");

    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    await screen.findByText("The import is finished.");

    const upload = backend.lastRequest("POST", "/api/v1/transactions/import");

    expect(upload?.form?.bank_format).toBe("generic");

    expect(JSON.parse(upload?.form?.mapping ?? "{}")).toEqual({
      header_row: 1,
      date: "When",
      date_format: "DD.MM.YYYY",
      time_zone: "Europe/Kyiv",
      decimal_separator: "auto",
      description: "What",
      amount: 3,
    });
  });

  it("lists recent imports and shows the result of one", async () => {
    backend.imports = [
      {
        id: "old-import",
        wallet_id: testWallet.id,
        bank_format: "revolut",
        file_kind: "csv",
        original_filename: "october.csv",
        file_size: 10,
        status: "completed",
        error: null,
        total_rows: 4,
        imported_count: 4,
        duplicates_skipped: 0,
        skipped_count: 0,
        error_count: 0,
        created_at: "2026-11-01T10:00:00.000Z",
        started_at: "2026-11-01T10:00:01.000Z",
        finished_at: "2026-11-01T10:00:02.000Z",
        errors: [],
        errors_truncated: false,
      },
    ];

    const user = renderImports();

    const item = (await screen.findByText("october.csv")).closest("li") as HTMLElement;

    expect(item).toHaveTextContent("4 imported, 0 already there, 0 errors");

    await user.click(within(item).getByRole("button", { name: /october.csv/ }));

    expect(await screen.findByRole("heading", { name: "Import result" })).toBeInTheDocument();
    expect(count("Imported")).toBe("4");
  });

  it("shows the chosen file with its size, and a way back to the form after an import", async () => {
    const user = renderImports();

    expect(await screen.findByText("Choose or drop a statement file")).toBeInTheDocument();

    await chooseFile(user, xlsx("november.xlsx", 84 * 1024));

    expect(screen.getByText("november.xlsx")).toBeInTheDocument();

    expect(
      screen.getByText("84 KB · the file is not kept after it has been read"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Upload and import" }));
    await screen.findByText("The import is finished.");

    expect(screen.queryByRole("button", { name: "Upload and import" })).not.toBeInTheDocument();

    expect(screen.getByRole("link", { name: "To transactions" })).toHaveAttribute(
      "href",
      "/transactions",
    );

    await user.click(screen.getByRole("button", { name: "Import another statement" }));

    expect(await screen.findByRole("button", { name: "Upload and import" })).toBeInTheDocument();
  });

  it("lists the import tips", async () => {
    renderImports();

    expect(await screen.findByRole("heading", { name: "Import tips" })).toBeInTheDocument();
    expect(screen.getByText("Take the statement for a whole month")).toBeInTheDocument();
  });

  it("is available in Ukrainian", async () => {
    const instance = createAppInstance({
      api: { fetch: backend.fetch, locks: null },
      queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      history: createMemoryHistory({ initialEntries: ["/imports"] }),
      language: "uk",
    });

    render(<App instance={instance} />);

    expect(await screen.findByRole("heading", { name: "Імпорт виписок" })).toBeInTheDocument();
  });
});

function count(label: string): string | null | undefined {
  return screen.getByText(label).closest("div")?.querySelector("dd")?.textContent;
}

describe("a PDF of another bank", () => {
  const found = {
    header_row: 1,
    date: 1,
    description: 2,
    amount: 3,
    balance: 4,
    date_format: "DD.MM.YYYY",
    time_zone: "Europe/Kyiv",
    decimal_separator: "auto",
    pdf_header_line: 2,
  };

  const preview = (form: Record<string, string>) => ({
    lines: [["Demo Bank"], ["Date", "Details", "Sum", "Rest"]],
    header_line: 2,
    columns: ["Date", "Details", "Sum", "Rest"],
    mapping: form.mapping ? JSON.parse(form.mapping) : found,
    template_used: false,
    rows: [
      { row_number: 2, cells: ["01.12.2026", "Coffee", "-100.00", "900.00"], error: null },
      { row_number: 3, cells: ["02.12.2026", "Books", "-50.00", "800.00"], error: null },
    ],
    total_rows: 2,
    error_count: 0,
    balance: {
      checked: 1,
      mismatch_count: 1,
      mismatches: [{ row_number: 3, expected: "850.00", actual: "800.00" }],
    },
  });

  const pdf = () => new File(["%PDF-1.4"], "statement.pdf", { type: "application/pdf" });

  async function open() {
    const user = renderImports();

    await user.click(await screen.findByRole("radio", { name: "Other bank" }));
    await chooseFile(user, pdf());

    return user;
  }

  it("shows the columns and the broken balance, takes a correction and imports it", async () => {
    backend.preview = preview;

    const user = await open();

    expect(await screen.findByLabelText("Amount")).toHaveValue("3");
    expect(screen.queryByText("Columns of the file")).not.toBeInTheDocument();
    expect(screen.getByText("Row 2: expected 850.00, the file says 800.00")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Books/ })).toHaveAttribute("data-wrong");
    expect(screen.getByRole("row", { name: /Coffee/ })).not.toHaveAttribute("data-wrong");

    await user.selectOptions(screen.getByLabelText("Description"), "");
    await waitFor(() => expect(backend.previews).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText("Reading the PDF…")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Upload and import" }));
    await waitFor(() => expect(backend.uploads).toBe(1));

    expect(backend.lastForm.bank_format).toBe("generic");

    const sent = JSON.parse(backend.lastForm.mapping ?? "{}");

    expect(sent).toMatchObject({ date: 1, amount: 3, pdf_header_line: 2 });
    expect(sent).not.toHaveProperty("description");
  });

  it("does not import until the needed columns are chosen", async () => {
    backend.preview = preview;

    const user = await open();

    await user.selectOptions(await screen.findByLabelText("Amount"), "");
    await user.click(screen.getByRole("button", { name: "Upload and import" }));

    expect(await screen.findByText(/Choose the date column/)).toBeInTheDocument();
    expect(backend.uploads).toBe(0);
  });

  it("says that a scan cannot be read", async () => {
    backend.previewError = "pdf_no_text";

    await open();

    expect(await screen.findByText(/looks like a scan or a photo/)).toBeInTheDocument();
  });
});
