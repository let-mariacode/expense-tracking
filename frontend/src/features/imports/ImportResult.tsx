import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ImportDetail, ImportRowStatus } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { invalidateMoney } from "@/features/transactions/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { failureKey, rowKey } from "./codes.ts";
import { importQueryOptions, importRowsQueryOptions } from "./queries.ts";

/** The state of one import: waiting, failed as a whole, or its counts and problem rows. */
export function ImportResult({ importId }: { importId: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const result = useQuery(importQueryOptions(api, importId));

  const status = result.data?.status;

  // New transactions change the lists, the balances and the analytics.
  useEffect(() => {
    if (status === "completed") void invalidateMoney(queryClient);
  }, [status, queryClient]);

  if (result.isPending) {
    return (
      <output className="block text-sm text-muted-foreground">{t("imports.loadingOne")}</output>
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

  return (
    <Card aria-label={t("imports.resultTitle")}>
      <CardHeader>
        <CardTitle>
          <h2>{t("imports.resultTitle")}</h2>
        </CardTitle>

        <p className="text-xs text-muted-foreground">
          {data.original_filename} · {t(`imports.formats.${data.bank_format}`)}
        </p>
      </CardHeader>

      <CardContent className="grid gap-4">
        {data.status === "pending" || data.status === "processing" ? (
          <output className="block text-sm">{t(`imports.status.${data.status}`)}</output>
        ) : null}

        {data.status === "failed" ? (
          <div role="alert" className="text-sm text-destructive">
            <p className="font-medium">{t("imports.status.failed")}</p>

            <p>{t(failureKey(data.error?.code ?? ""))}</p>
          </div>
        ) : null}

        {data.status === "completed" ? <Counts data={data} /> : null}

        {data.status === "completed" ? <Problems data={data} /> : null}
      </CardContent>
    </Card>
  );
}

function Counts({ data }: { data: ImportDetail }) {
  const { t } = useTranslation();

  const items = [
    ["total", data.total_rows],
    ["imported", data.imported_count],
    ["duplicates", data.duplicates_skipped],
    ["skipped", data.skipped_count],
    ["errors", data.error_count],
  ] as const;

  return (
    <div className="grid gap-3">
      <p className="text-sm font-medium">{t("imports.status.completed")}</p>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {items.map(([key, count]) => (
          <div key={key} className="rounded-lg bg-muted/60 p-3">
            <dt className="text-xs text-muted-foreground">{t(`imports.counts.${key}`)}</dt>

            <dd className="text-lg font-semibold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>

      {data.imported_count === 0 && data.duplicates_skipped > 0 ? (
        <p className="text-sm text-muted-foreground">{t("imports.allDuplicates")}</p>
      ) : null}
    </div>
  );
}

/** Row errors first (already in the result), then lists of skipped rows and duplicates on request. */
function Problems({ data }: { data: ImportDetail }) {
  const { t } = useTranslation();

  return (
    <div className="grid gap-3">
      {data.error_count > 0 ? (
        <section className="grid gap-2">
          <h3 className="text-sm font-medium">{t("imports.errorsTitle")}</h3>

          <RowTable
            rows={data.errors.map((row) => ({
              row_number: row.row_number,
              code: row.code,
              status: "error" as const,
            }))}
          />

          {data.errors_truncated ? (
            <MoreRows importId={data.id} status="error" skip={data.errors.length} />
          ) : null}
        </section>
      ) : null}

      {data.skipped_count > 0 ? <RowSection importId={data.id} status="skipped" /> : null}

      {data.duplicates_skipped > 0 ? <RowSection importId={data.id} status="duplicate" /> : null}
    </div>
  );
}

interface TableRow {
  row_number: number;
  code: string | null;
  status: ImportRowStatus;
}

function RowTable({ rows }: { rows: TableRow[] }) {
  const { t } = useTranslation();

  return (
    <table className="w-full text-left text-sm">
      <thead className="text-xs text-muted-foreground">
        <tr>
          <th className="w-24 py-1 font-normal">{t("imports.rowNumber")}</th>

          <th className="py-1 font-normal">{t("imports.reason")}</th>
        </tr>
      </thead>

      <tbody>
        {rows.map((row) => (
          <tr key={row.row_number} className="border-t">
            <td className="py-1 tabular-nums">{row.row_number}</td>

            <td className="py-1">
              {row.status === "duplicate" ? t("imports.row.duplicate") : t(rowKey(row.code))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A collapsed list that loads its rows only when opened. */
function RowSection({ importId, status }: { importId: string; status: "skipped" | "duplicate" }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">
        {t(status === "skipped" ? "imports.skippedTitle" : "imports.duplicatesTitle")}
      </summary>

      {open ? <PagedRows importId={importId} status={status} skip={0} /> : null}
    </details>
  );
}

/** Rows beyond the ones the result already lists. */
function MoreRows({
  importId,
  status,
  skip,
}: {
  importId: string;
  status: ImportRowStatus;
  skip: number;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return open ? (
    <PagedRows importId={importId} status={status} skip={skip} />
  ) : (
    <div>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {t("imports.showAllErrors")}
      </Button>
    </div>
  );
}

function PagedRows({
  importId,
  status,
  skip,
}: {
  importId: string;
  status: ImportRowStatus;
  skip: number;
}) {
  const api = useApi();
  const { t } = useTranslation();
  const rows = useInfiniteQuery(importRowsQueryOptions(api, importId, status));

  if (rows.isPending)
    return <output className="block text-sm text-muted-foreground">{t("common.loading")}</output>;

  if (rows.isError) {
    return (
      <ErrorNotice
        message="imports.loadError"
        detail={errorMessageKey(rows.error)}
        onRetry={() => void rows.refetch()}
      />
    );
  }

  const all = rows.data.pages.flatMap((page) => page.rows).slice(skip);

  return (
    <div className="grid gap-2 pt-2">
      <RowTable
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
            variant="outline"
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
