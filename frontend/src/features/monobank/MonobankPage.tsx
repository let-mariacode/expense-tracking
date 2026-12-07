import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { MonobankStatus } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ConfirmButton } from "@/components/ConfirmButton.tsx";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { walletsQueryKey } from "@/features/wallets/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { monobankQueryKey, monobankQueryOptions } from "./queries.ts";

/** Months of history to offer; 0 is "from now on", 120 is "everything there is". */
const HISTORY_OPTIONS = [0, 1, 3, 6, 12, 24, 120] as const;

export function MonobankPage() {
  const api = useApi();
  const { t } = useTranslation();
  const status = useQuery(monobankQueryOptions(api));

  if (status.isPending) {
    return <output className="block text-sm text-muted-foreground">{t("common.loading")}</output>;
  }

  if (status.isError) {
    return (
      <ErrorNotice
        message="monobank.loadError"
        detail={errorMessageKey(status.error)}
        onRetry={() => void status.refetch()}
      />
    );
  }

  const { data } = status;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t("monobank.title")}</h1>

        <p className="text-sm text-muted-foreground">{t("monobank.intro")}</p>
      </div>

      {!data.available ? (
        <p className="text-sm">{t("monobank.unavailable")}</p>
      ) : (
        <>
          {data.connected ? <Connection status={data} /> : null}

          {!data.connected || data.status === "invalid_token" ? <ConnectForm /> : null}
        </>
      )}
    </div>
  );
}

function HistorySelect(props: { id: string; value: number; onChange: (months: number) => void }) {
  const { t } = useTranslation();

  return (
    <Field id={props.id} label={t("monobank.history")} hint={t("monobank.historyHint")}>
      <NativeSelect
        id={props.id}
        className="w-full"
        value={String(props.value)}
        onChange={(event) => props.onChange(Number(event.target.value))}
      >
        {HISTORY_OPTIONS.map((months) => (
          <NativeSelectOption key={months} value={String(months)}>
            {t(`monobank.historyOptions.${months}`)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  );
}

/** Refreshes the status and the wallets after a change of the connection. */
function useRefresh() {
  const queryClient = useQueryClient();

  return async () => {
    await queryClient.invalidateQueries({ queryKey: monobankQueryKey });
    await queryClient.invalidateQueries({ queryKey: walletsQueryKey });
  };
}

const ERRORS: Record<string, TranslationKey> = {
  invalid_monobank_token: "monobank.errors.invalid_token",
  monobank_rate_limited: "monobank.errors.rate_limited",
  monobank_unavailable: "monobank.errors.unavailable",
  queue_unavailable: "monobank.errors.queue_unavailable",
};

function actionError(error: unknown): TranslationKey {
  const code = (error as { code?: string }).code;

  return (code ? ERRORS[code] : undefined) ?? errorMessageKey(error);
}

function ConnectForm() {
  const api = useApi();
  const { t } = useTranslation();
  const refresh = useRefresh();

  const [token, setToken] = useState("");
  const [months, setMonths] = useState(0);
  const [missing, setMissing] = useState(false);

  const connect = useMutation({
    mutationFn: () => api.connectMonobank(token.trim(), months),
    onSuccess: refresh,
    // The token is not kept in the page, whether it was accepted or not.
    onSettled: () => setToken(""),
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMissing(!token.trim());

    if (token.trim()) connect.mutate();
  }

  const error = missing
    ? "monobank.errors.token_required"
    : connect.isError
      ? actionError(connect.error)
      : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("monobank.connectTitle")}</h2>
        </CardTitle>
      </CardHeader>

      <CardContent>
        <form className="grid gap-4" onSubmit={onSubmit} noValidate>
          <Field id="monobank-token" label={t("monobank.token")} hint={t("monobank.tokenHint")}>
            <Input
              id="monobank-token"
              type="password"
              autoComplete="off"
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </Field>

          <HistorySelect id="monobank-history" value={months} onChange={setMonths} />

          {error ? <ErrorNotice message={error} /> : null}

          <div>
            <Button type="submit" disabled={connect.isPending}>
              {connect.isPending ? t("monobank.connecting") : t("monobank.connect")}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function Connection({ status }: { status: MonobankStatus }) {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const refresh = useRefresh();
  const [months, setMonths] = useState(0);

  const sync = useMutation({ mutationFn: () => api.syncMonobank(months), onSuccess: refresh });
  const disconnect = useMutation({
    mutationFn: () => api.disconnectMonobank(),
    onSuccess: refresh,
  });

  const failed = sync.isError ? sync.error : disconnect.isError ? disconnect.error : undefined;
  const dateTime = (iso: string) => new Date(iso).toLocaleString(i18n.language);

  return (
    <section className="grid gap-4">
      {status.status === "invalid_token" ? (
        <ErrorNotice message="monobank.tokenRevoked" />
      ) : (
        <p className="text-sm">
          {t(status.webhook_registered ? "monobank.live" : "monobank.scheduled")}
        </p>
      )}

      <ul className="grid gap-2">
        {status.accounts.map((account) => (
          <li
            key={account.wallet_id}
            className="grid gap-1 rounded-lg bg-background p-3 text-sm ring-1 ring-foreground/10"
          >
            <span className="font-medium">{account.wallet_name}</span>

            <span>
              {t("monobank.bankBalance", {
                amount: formatMoney(account.bank_balance, account.currency, {
                  locale: i18n.language,
                }),
              })}
            </span>

            {/^-?0+(\.0+)?$/.test(account.credit_limit) ? null : (
              <span className="text-muted-foreground">
                {t("monobank.creditLimit", {
                  amount: formatMoney(account.credit_limit, account.currency, {
                    locale: i18n.language,
                  }),
                })}
              </span>
            )}

            <span className="text-muted-foreground">
              {account.archived
                ? t("monobank.archived")
                : account.syncing
                  ? t("monobank.syncing")
                  : account.last_synced_at
                    ? t("monobank.lastSynced", { time: dateTime(account.last_synced_at) })
                    : null}
            </span>

            {account.loading_history ? (
              <span className="text-muted-foreground">
                {t("monobank.loadingHistory", { time: dateTime(account.history_from) })}
              </span>
            ) : null}

            {account.error_code ? (
              <span className="text-destructive">{t("monobank.accountError")}</span>
            ) : null}
          </li>
        ))}
      </ul>

      {status.status === "active" ? (
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
          <HistorySelect id="monobank-sync-history" value={months} onChange={setMonths} />

          <Button type="button" disabled={sync.isPending} onClick={() => sync.mutate()}>
            {t("monobank.syncNow")}
          </Button>
        </div>
      ) : null}

      {failed ? <ErrorNotice message={actionError(failed)} /> : null}

      <div>
        <ConfirmButton
          label={t("monobank.disconnect")}
          question={t("monobank.disconnectQuestion")}
          confirmLabel={t("monobank.disconnect")}
          disabled={disconnect.isPending}
          onConfirm={() => disconnect.mutate()}
        />
      </div>
    </section>
  );
}
