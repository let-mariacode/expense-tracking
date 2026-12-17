import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorBlock } from "@/components/ui/error-state.tsx";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ImportDetail, ImportRowStatus } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { useWalletName } from "@/features/imports/use-wallet-name.ts";
import { invalidateMoney } from "@/features/transactions/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";
import { failureKey, rowKey } from "./codes.ts";
import { importQueryOptions, importRowsQueryOptions, importsQueryKey } from "./queries.ts";

/** The state of one import: waiting, failed as a whole, or its counts and problem rows. */
export function ImportResult(props: {
  importId: string;
  /** Mobile: shorter titles, four tiles and a stacked button pair. */
  compact: boolean;
  onAnother(): void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const result = useQuery(importQueryOptions(api, props.importId));
  const walletName = useWalletName(result.data?.wallet_id);

  const status = result.data?.status;

  // New transactions change the lists, the balances and the analytics.
  useEffect(() => {
    if (status === "completed") void invalidateMoney(queryClient);

    // The "Recent imports" list keeps the status it had when the import was queued.
    if (status === "completed" || status === "failed") {
      void queryClient.invalidateQueries({ queryKey: importsQueryKey, exact: true });
    }
  }, [status, queryClient]);

  if (result.isPending) {
    return (
      <output className="grid gap-3" aria-label={t("imports.loadingOne")}>
        <Skeleton className="h-8 w-60 rounded-12" />

        <Skeleton className="h-20 rounded-16" />
      </output>
    );
  }

  if (result.isError) {
    return (
      <ErrorNotice
        message="imports.loadError"
        detail={errorMessageKey(result.error)}
        onRetry={() => void result.refetch()}
      />
    );
  }

  const data = result.data;
  const compact = props.compact;

  const buttons = (
    <div className={cn("flex gap-3", compact ? "flex-col-reverse" : "flex-wrap")}>
      <Button
        type="button"
        variant="secondary"
        className={compact ? "h-12" : "h-11.5"}
        onClick={props.onAnother}
      >
        {t("imports.importAnother")}
      </Button>

      <Button asChild className={compact ? "h-12 text-15" : "h-11.5 text-14"}>
        <Link to="/transactions">{t("imports.toTransactions")}</Link>
      </Button>
    </div>
  );

  return (
    <section aria-label={t("imports.resultTitle")} className="grid gap-5">
      <header className="grid gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className={cn("font-extrabold", compact ? "text-26" : "text-18")}>
            {t(compact ? "imports.resultTitleShort" : "imports.resultTitle")}
          </h2>

          {data.status === "completed" ? (
            <span
              className={cn(
                "rounded-pill bg-accent-from/14 px-3 py-1.5 font-bold text-accent-text",
                compact ? "text-12" : "text-13",
              )}
            >
              <span aria-hidden>✓</span>{" "}
              {compact ? t("imports.statusShort.completed") : t("imports.status.completed")}
            </span>
          ) : null}
        </div>

        <p className="text-13 text-muted-foreground">
          {[
            data.original_filename,
            compact ? null : t(`imports.formats.${data.bank_format}`),
            walletName,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </header>

      {data.status === "pending" || data.status === "processing" ? (
        <output className="block text-14">{t(`imports.status.${data.status}`)}</output>
      ) : null}

      {data.status === "failed" ? (
        <ErrorBlock title={t("imports.status.failed")}>
          {t(failureKey(data.error?.code ?? ""))}
        </ErrorBlock>
      ) : null}

      {data.status === "completed" ? <Counts data={data} compact={compact} /> : null}

      {data.status === "completed" ? <Problems data={data} compact={compact} /> : null}

      {buttons}
    </section>
  );
}

function Counts({ data, compact }: { data: ImportDetail; compact: boolean }) {
  const { t } = useTranslation();

  const items = [
    ["total", data.total_rows, ""],
    ["imported", data.imported_count, "text-income"],
    ["duplicates", data.duplicates_skipped, ""],
    ["skipped", data.skipped_count, ""],
    ["errors", data.error_count, "text-danger-foreground"],
  ] as const;

  // The mobile design has no "Skipped" tile.
  const shown = compact ? items.filter(([key]) => key !== "skipped") : items;

  return (
    <div className="grid gap-3">
      <dl className={cn("grid", compact ? "grid-cols-2 gap-3" : "grid-cols-5 gap-2.5")}>
        {shown.map(([key, count, tone]) => (
          <div
            key={key}
            className={cn(
              "grid gap-1 border border-border",
              compact ? "rounded-18 bg-card px-4 py-3.5" : "rounded-16 bg-field p-3.5",
            )}
          >
            <dt className="text-12 font-semibold text-muted-foreground">
              {t(`imports.counts.${key}`)}
            </dt>

            <dd
              className={cn("font-extrabold tabular-nums", compact ? "text-22" : "text-24", tone)}
            >
              {count}
            </dd>
          </div>
        ))}
      </dl>

      {data.imported_count === 0 && data.duplicates_skipped > 0 ? (
        <p className="text-14 text-muted-foreground">{t("imports.allDuplicates")}</p>
      ) : null}
    </div>
  );
}

/** Row errors first (already in the result), then lists of skipped rows and duplicates on request. */
function Problems({ data, compact }: { data: ImportDetail; compact: boolean }) {
  const { t } = useTranslation();

  return (
    <div className="grid gap-3">
      {data.error_count > 0 ? (
        <section className="grid gap-2">
          <h3 className={cn("font-extrabold", compact ? "text-14" : "text-14")}>
            {t("imports.errorsTitle")}
          </h3>

          <RowTable
            compact={compact}
            rows={data.errors.map((row) => ({
              row_number: row.row_number,
              code: row.code,
              status: "error" as const,
            }))}
          />

          {data.errors_truncated ? (
            <MoreRows
              importId={data.id}
              status="error"
              skip={data.errors.length}
              compact={compact}
            />
          ) : null}
        </section>
      ) : null}

      {data.possible_duplicates_count > 0 ? (
        <PossibleDuplicates data={data} compact={compact} />
      ) : null}

      {data.skipped_count > 0 ? (
        <RowSection importId={data.id} status="skipped" compact={compact} />
      ) : null}

      {data.duplicates_skipped > 0 ? (
        <RowSection importId={data.id} status="duplicate" compact={compact} />
      ) : null}
    </div>
  );
}

/**
 * A warning, not a skip: the same operation read from another file (a PDF and an
 * XLSX word it differently) may now be stored twice. The user decides.
 */
function PossibleDuplicates({ data, compact }: { data: ImportDetail; compact: boolean }) {
  const { t, i18n } = useTranslation();

  return (
    <section
      aria-label={t("imports.possibleTitle", { count: data.possible_duplicates_count })}
      className="grid gap-2"
    >
      <h3 className="text-14 font-extrabold">
        {t("imports.possibleTitle", { count: data.possible_duplicates_count })}
      </h3>

      <p className={cn("text-muted-foreground", compact ? "text-12" : "text-13")}>
        {t("imports.possibleNote")}
      </p>

      <ul className="grid gap-2">
        {data.possible_duplicates.map((item) => (
          <li
            key={`${item.transaction_id}-${item.existing_transaction_id}`}
            className="grid gap-0.5 rounded-12 bg-field px-3 py-2.5"
          >
            <span className="text-13 font-bold">
              {item.description}
              <span className="font-normal text-muted-soft"> ↔ </span>
              {item.existing_description}
            </span>

            <span className="text-12 text-muted-soft tabular-nums">
              {formatMoney(item.amount, item.currency, { locale: i18n.language })} ·{" "}
              {new Date(item.occurred_at).toLocaleString(i18n.language)}
            </span>
          </li>
        ))}
      </ul>

      {data.possible_duplicates_count > data.possible_duplicates.length ? (
        <p className="text-12 text-muted-soft">
          {t("imports.possibleMore", {
            count: data.possible_duplicates_count - data.possible_duplicates.length,
          })}
        </p>
      ) : null}
    </section>
  );
}

interface TableRow {
  row_number: number;
  code: string | null;
  status: ImportRowStatus;
}

const TAGS: Record<ImportRowStatus, string> = {
  error: "bg-destructive/14 text-destructive",
  skipped: "bg-avatar-7/14 text-avatar-7",
  duplicate: "bg-hover-strong text-muted-foreground",
  imported: "bg-hover-strong text-muted-foreground",
};

function RowTable({ rows, compact }: { rows: TableRow[]; compact: boolean }) {
  const { t } = useTranslation();

  const reason = (row: TableRow) =>
    row.status === "duplicate" ? t("imports.row.duplicate") : t(rowKey(row.code));

  const tag = (row: TableRow) => (
    <span
      className={cn(
        "shrink-0 rounded-pill font-bold",
        compact ? "px-2.25 py-0.75 text-11" : "px-2.5 py-1 text-12",
        TAGS[row.status],
      )}
    >
      {row.status === "error"
        ? t("imports.tag.error")
        : row.status === "skipped"
          ? t("imports.tag.skipped")
          : t("imports.tag.duplicate")}
    </span>
  );

  if (compact) {
    return (
      <ul className="rounded-22 border border-border bg-card px-4.5 pb-3">
        {rows.map((row) => (
          <li
            key={row.row_number}
            className="flex items-center gap-3 border-t border-sidebar-border py-3 first:border-t-0"
          >
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="text-13 font-bold tabular-nums">
                {t("imports.rowLabel", { n: row.row_number })}
              </span>

              <span className="text-13 text-chip-foreground">{reason(row)}</span>
            </span>

            {tag(row)}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <table className="w-full text-left text-14">
      <thead className="text-12 font-bold tracking-wide text-muted-soft uppercase">
        <tr>
          <th className="w-27.5 py-2 font-bold">{t("imports.rowNumber")}</th>

          <th className="py-2 font-bold">{t("imports.reason")}</th>

          <th className="py-2">
            <span className="sr-only">{t("imports.status.label")}</span>
          </th>
        </tr>
      </thead>

      <tbody>
        {rows.map((row) => (
          <tr key={row.row_number} className="border-t border-sidebar-border">
            <td className="py-3 font-bold tabular-nums">{row.row_number}</td>

            <td className="py-3 text-chip-foreground">{reason(row)}</td>

            <td className="py-3 text-right">{tag(row)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A collapsed list that loads its rows only when opened. */
function RowSection(props: {
  importId: string;
  status: "skipped" | "duplicate";
  compact: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-14 font-bold">
        {t(props.status === "skipped" ? "imports.skippedTitle" : "imports.duplicatesTitle")}
      </summary>

      {open ? (
        <PagedRows
          importId={props.importId}
          status={props.status}
          skip={0}
          compact={props.compact}
        />
      ) : null}
    </details>
  );
}

/** Rows beyond the ones the result already lists. */
function MoreRows(props: {
  importId: string;
  status: ImportRowStatus;
  skip: number;
  compact: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return open ? (
    <PagedRows
      importId={props.importId}
      status={props.status}
      skip={props.skip}
      compact={props.compact}
    />
  ) : (
    <div>
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        {t("imports.showAllErrors")}
      </Button>
    </div>
  );
}

function PagedRows(props: {
  importId: string;
  status: ImportRowStatus;
  skip: number;
  compact: boolean;
}) {
  const api = useApi();
  const { t } = useTranslation();
  const rows = useInfiniteQuery(importRowsQueryOptions(api, props.importId, props.status));

  if (rows.isPending) {
    return <output className="block text-14 text-muted-foreground">{t("common.loading")}</output>;
  }

  if (rows.isError) {
    return (
      <ErrorNotice
        message="imports.loadError"
        detail={errorMessageKey(rows.error)}
        onRetry={() => void rows.refetch()}
      />
    );
  }

  const all = rows.data.pages.flatMap((page) => page.rows).slice(props.skip);

  return (
    <div className="grid gap-2 pt-2">
      <RowTable
        compact={props.compact}
        rows={all.map((row) => ({
          row_number: row.row_number,
          code: row.code,
          status: row.status,
        }))}
      />

      {rows.hasNextPage ? (
        <div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={rows.isFetchingNextPage}
            onClick={() => void rows.fetchNextPage()}
          >
            {t("common.loadMore")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
