import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { MonobankStatus } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { useLayout } from "@/app/layouts/use-layout.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { ErrorLine } from "@/components/ui/error-state.tsx";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { walletColor, currencySymbol } from "@/features/wallets/view.ts";
import { walletsQueryKey } from "@/features/wallets/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";
import { HistoryProgress } from "./HistoryProgress.tsx";
import { monobankQueryKey, monobankQueryOptions } from "./queries.ts";
import {
  formatAgo,
  lastSyncedAt,
  loadingAccounts,
  secondsLeft,
  SYNC_COOLDOWN_SECONDS,
} from "./view.ts";

/** Months of history to offer; 0 is "from now on", 120 is "everything there is". */
const HISTORY_OPTIONS = [0, 1, 3, 6, 12, 24, 120] as const;

const CARD = "rounded-24 border border-border bg-card";

const SELECT = "h-11.5 rounded-12 border-border bg-field px-3.5 text-15 font-semibold";

type Account = MonobankStatus["accounts"][number];

export function MonobankPage() {
  const api = useApi();
  const { t } = useTranslation();
  const mobile = useLayout() === "mobile";
  const status = useQuery(monobankQueryOptions(api));

  if (status.isPending) {
    return (
      <div aria-hidden className="grid gap-5">
        <Skeleton className="h-10 w-72 rounded-12" />

        <Skeleton className="h-32 rounded-24" />

        <Skeleton className="h-72 rounded-24" />
      </div>
    );
  }

  if (status.isError) {
    return (
      <ErrorCard
        title={t("monobank.loadError")}
        actions={
          <Button variant="secondary" onClick={() => void status.refetch()}>
            {t("common.retry")}
          </Button>
        }
      >
        {t(errorMessageKey(status.error))}
      </ErrorCard>
    );
  }

  const { data } = status;
  const connected = data.connected;

  if (!data.available) {
    return (
      <div className="grid gap-5">
        <Title mobile={mobile} connected={false} />

        <p className="rounded-20 border border-border bg-card px-6 py-5 text-14 text-muted-foreground">
          {t("monobank.unavailable")}
        </p>
      </div>
    );
  }

  if (!connected) {
    return (
      <div className="grid gap-5">
        <Title mobile={mobile} connected={false} />

        <div className={mobile ? "grid" : "flex flex-wrap items-start gap-5"}>
          <ConnectCard mobile={mobile} />

          {mobile ? null : <WhatHappens />}
        </div>
      </div>
    );
  }

  return <Connected status={data} mobile={mobile} />;
}

function Title(props: { mobile: boolean; connected: boolean; pill?: React.ReactNode }) {
  const { t } = useTranslation();

  if (props.mobile) {
    return (
      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-26 font-extrabold tracking-brand">
            {props.connected ? t("monobank.title") : t("monobank.connectCard.title")}
          </h1>

          {props.pill}
        </div>

        {props.connected ? null : (
          <p className="text-13 leading-normal text-muted-foreground">
            {t("monobank.connectCard.mobileSubtitle")}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="grid gap-1">
      <h1 className="text-28 font-extrabold tracking-brand">{t("monobank.title")}</h1>

      <p className="text-14 text-muted-foreground">{t("monobank.subtitle")}</p>
    </div>
  );
}

function Pill(props: { tone: "ok" | "bad" | "warn"; mobile?: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "rounded-pill px-3 py-1.5 font-bold whitespace-nowrap",
        props.mobile ? "text-12" : "text-13",
        props.tone === "ok" && "bg-accent-from/14 text-accent-text",
        props.tone === "bad" && "bg-destructive/14 text-danger-foreground",
        props.tone === "warn" && "bg-avatar-7/14 text-avatar-7",
      )}
    >
      {props.children}
    </span>
  );
}

function HistorySelect(props: {
  id: string;
  value: number;
  onChange: (months: number) => void;
  /** Just the select (its label is for screen readers): the one beside the sync button. */
  compact?: boolean;
}) {
  const { t } = useTranslation();

  if (props.compact) {
    return (
      <div className="grid gap-1.5">
        <label htmlFor={props.id} className="sr-only">
          {t("monobank.history")}
        </label>

        <NativeSelect
          id={props.id}
          className="w-full"
          fieldClassName={SELECT}
          value={String(props.value)}
          onChange={(event) => props.onChange(Number(event.target.value))}
        >
          {HISTORY_OPTIONS.map((months) => (
            <NativeSelectOption key={months} value={String(months)}>
              {t(`monobank.historyOptions.${months}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
    );
  }

  return (
    <Field id={props.id} label={t("monobank.history")} hint={t("monobank.historyHint")}>
      <NativeSelect
        id={props.id}
        className="w-full"
        fieldClassName={SELECT}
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

const STEPS = ["s1", "s2", "s3"] as const;

function ConnectCard({ mobile }: { mobile: boolean }) {
  const api = useApi();
  const { t } = useTranslation();
  const refresh = useRefresh();

  const [token, setToken] = useState("");
  const [months, setMonths] = useState(12);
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
    <section
      className={cn(
        "grid",
        mobile
          ? "gap-3.5 rounded-22 border border-border bg-card p-4.5"
          : `${CARD} flex-[3_1_28.75rem] gap-4.5 p-6`,
      )}
    >
      {mobile ? null : (
        <h2 className="text-18 font-extrabold">{t("monobank.connectCard.title")}</h2>
      )}

      <ol className={cn("grid", mobile ? "gap-3" : "gap-3.5")}>
        {STEPS.map((step, index) => (
          <li key={step} className="flex gap-3">
            <span
              aria-hidden
              className={cn(
                "flex shrink-0 items-center justify-center rounded-pill bg-selected font-extrabold",
                mobile ? "size-6.5 text-12" : "size-7 text-13",
              )}
            >
              {index + 1}
            </span>

            <span
              className={cn("leading-normal text-chip-foreground", mobile ? "text-13" : "text-14")}
            >
              {t(`monobank.connectCard.${mobile ? "stepsShort" : "steps"}.${step}`)}
            </span>
          </li>
        ))}
      </ol>

      <form className="grid gap-4" onSubmit={onSubmit} noValidate>
        <Field
          id="monobank-token"
          label={t("monobank.token")}
          hint={t(mobile ? "monobank.connectCard.tokenHintShort" : "monobank.tokenHint")}
        >
          <Input
            id="monobank-token"
            type="password"
            autoComplete="off"
            className="h-12"
            aria-invalid={error ? true : undefined}
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
        </Field>

        <HistorySelect id="monobank-history" value={months} onChange={setMonths} />

        {error ? <ErrorLine>{t(error)}</ErrorLine> : null}

        <Button
          type="submit"
          size="lg"
          className="h-12.5 w-full font-extrabold"
          disabled={connect.isPending}
        >
          {connect.isPending ? (
            <>
              <Loader2 aria-hidden className="size-4 animate-spin" />

              {t("monobank.connecting")}
            </>
          ) : (
            t("monobank.connect")
          )}
        </Button>
      </form>
    </section>
  );
}

function WhatHappens() {
  const { t } = useTranslation();

  return (
    <section className={cn(CARD, "grid flex-[2_1_18.75rem] gap-3 p-6")}>
      <h2 className="text-16 font-extrabold">{t("monobank.what.title")}</h2>

      <p className="text-14 leading-relaxed text-chip-foreground">{t("monobank.what.text")}</p>

      <p className="text-13 leading-normal text-muted-soft">{t("monobank.what.note")}</p>
    </section>
  );
}

/** The current time, refreshed every 30 seconds, for "5 min ago". */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);

    return () => clearInterval(timer);
  }, []);

  return now;
}

/** Seconds left before the next manual sync is allowed; Monobank gives one request a minute. */
function useCooldown(): [number, () => void] {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (until <= Date.now()) return;

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [until]);

  return [
    secondsLeft(until, now),
    () => {
      const start = Date.now();

      setNow(start);
      setUntil(start + SYNC_COOLDOWN_SECONDS * 1000);
    },
  ];
}

function Connected({ status, mobile }: { status: MonobankStatus; mobile: boolean }) {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const refresh = useRefresh();

  const [months, setMonths] = useState(0);
  const [disconnecting, setDisconnecting] = useState(false);
  const [cooldown, startCooldown] = useCooldown();

  const sync = useMutation({
    mutationFn: () => api.syncMonobank(months),
    onSuccess: refresh,
    onMutate: startCooldown,
  });

  const disconnect = useMutation({
    mutationFn: () => api.disconnectMonobank(),
    onSuccess: refresh,
  });

  const active = status.status === "active";
  const failed = sync.isError ? sync.error : disconnect.isError ? disconnect.error : undefined;
  const last = lastSyncedAt(status.accounts);
  const now = useNow();
  const ago = last ? formatAgo(last, i18n.language, now) : null;
  const loading = loadingAccounts(status.accounts);

  const lastLine = last
    ? t("monobank.lastSyncedAgo", { ago: ago ?? t("monobank.justNow") })
    : t("monobank.neverSynced");

  const pill = active ? (
    <Pill tone="ok" mobile={mobile}>
      <span aria-hidden>●</span> {t("monobank.statusConnected")}
    </Pill>
  ) : (
    <Pill tone="bad" mobile={mobile}>
      {t("monobank.statusRevoked")}
    </Pill>
  );

  const syncButton = active ? (
    <Button
      type="button"
      variant="secondary"
      disabled={sync.isPending || cooldown > 0}
      className={cn(mobile ? "h-12 rounded-14" : "h-11.5", cooldown > 0 && "text-muted-soft")}
      onClick={() => sync.mutate()}
    >
      {cooldown > 0 ? t("monobank.syncIn", { seconds: cooldown }) : t("monobank.syncNow")}
    </Button>
  ) : null;

  const disconnectButton = (
    <Button
      type="button"
      variant="destructive"
      className={cn(mobile ? "h-12 rounded-14" : "h-11.5")}
      disabled={disconnect.isPending}
      onClick={() => setDisconnecting(true)}
    >
      {t("monobank.disconnect")}
    </Button>
  );

  const confirm = (
    <ConfirmDialog
      open={disconnecting}
      onOpenChange={setDisconnecting}
      title={t("monobank.disconnect")}
      description={t("monobank.disconnectQuestion")}
      confirmLabel={t("monobank.disconnect")}
      presentation={mobile ? "sheet" : "dialog"}
      onConfirm={() => disconnect.mutate()}
    />
  );

  const errors = (
    <>
      {status.status === "invalid_token" ? <ErrorNotice message="monobank.tokenRevoked" /> : null}

      {failed ? <ErrorNotice message={actionError(failed)} /> : null}
    </>
  );

  const accounts = (
    <AccountsCard accounts={status.accounts} mobile={mobile} locale={i18n.language} />
  );

  const history =
    loading.length > 0 ? <HistoryProgress compact={mobile} accounts={loading} /> : null;

  if (mobile) {
    return (
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <Title mobile connected pill={pill} />

          <p className="text-13 text-muted-foreground">{lastLine}</p>
        </div>

        {errors}

        {history}

        {accounts}

        <div className="grid gap-2.5">
          {active ? (
            <HistorySelect id="monobank-sync-history" value={months} onChange={setMonths} compact />
          ) : null}

          {syncButton}

          {disconnectButton}
        </div>

        {confirm}

        {status.status === "invalid_token" ? <ConnectCard mobile /> : null}
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <Title mobile={false} connected />

      <section className={cn(CARD, "flex flex-wrap items-center justify-between gap-4 p-6")}>
        <div className="grid gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            {pill}

            <span className="text-13 text-muted-foreground">{lastLine}</span>
          </div>

          <p className="text-13 text-muted-soft">{t("monobank.tokenStored")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {active ? (
            <div className="w-52">
              <HistorySelect
                id="monobank-sync-history"
                value={months}
                onChange={setMonths}
                compact
              />
            </div>
          ) : null}

          {syncButton}

          {disconnectButton}
        </div>
      </section>

      {errors}

      {history}

      {accounts}

      <WebhookCard on={status.webhook_registered} state={status.webhook_state} />

      {confirm}

      {status.status === "invalid_token" ? (
        <div className="flex">
          <ConnectCard mobile={false} />
        </div>
      ) : null}
    </div>
  );
}

function accountTag(account: Account) {
  return account.wallet_name;
}

function AccountsCard(props: { accounts: readonly Account[]; mobile: boolean; locale: string }) {
  const { t } = useTranslation();
  const { mobile, locale } = props;

  const details = (account: Account) =>
    [
      account.currency,
      account.archived ? t("monobank.archived") : account.syncing ? t("monobank.syncing") : null,
      /^-?0+(\.0+)?$/.test(account.credit_limit)
        ? null
        : t("monobank.creditLimit", {
            amount: formatMoney(account.credit_limit, account.currency, { locale }),
          }),
    ]
      .filter(Boolean)
      .join(" · ");

  return (
    <section
      className={cn(
        "grid",
        mobile ? "rounded-22 border border-border bg-card px-4 pt-1.5 pb-2" : `${CARD} px-6 pb-4`,
      )}
    >
      <h2 className={cn("font-extrabold", mobile ? "py-3.5 pb-1.5 text-16" : "pt-4 pb-2 text-18")}>
        {t("monobank.accounts.title")}
      </h2>

      <ul>
        {props.accounts.map((account) => (
          <li
            key={account.wallet_id}
            className={cn(
              "flex flex-wrap items-center border-t border-sidebar-border",
              mobile ? "gap-3 py-3" : "gap-3.5 py-3.5",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "flex shrink-0 items-center justify-center font-extrabold",
                walletColor(account.wallet_id),
                mobile ? "size-10 rounded-13 text-15" : "size-11 rounded-14 text-16",
              )}
            >
              {currencySymbol(account.currency)}
            </span>

            <span className={cn("grid min-w-0 gap-0.5", mobile ? "flex-1" : "flex-[1_1_12.5rem]")}>
              <span className={cn("truncate font-bold", mobile ? "text-14" : "text-15")}>
                {account.wallet_name}
              </span>

              <span
                className={cn("text-muted-foreground", mobile ? "text-12 tabular-nums" : "text-13")}
              >
                {mobile
                  ? formatMoney(account.bank_balance, account.currency, { locale })
                  : details(account)}
              </span>

              {account.error_code ? (
                <span className="text-12 text-danger-foreground">{t("monobank.accountError")}</span>
              ) : null}
            </span>

            {mobile ? null : (
              <span className="text-15 font-bold tabular-nums">
                {formatMoney(account.bank_balance, account.currency, { locale })}
              </span>
            )}

            <span
              className={cn(
                "rounded-pill bg-accent-from/14 font-bold whitespace-nowrap text-accent-text",
                mobile ? "px-2.25 py-1 text-11" : "px-3 py-1.5 text-13",
              )}
            >
              {mobile
                ? t("monobank.accounts.linkedShort")
                : t("monobank.accounts.linked", { name: accountTag(account) })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function WebhookCard({
  on,
  state,
}: {
  on: boolean;
  state: "ok" | "repaired" | "repair_failed" | null;
}) {
  const { t } = useTranslation();

  return (
    <section className="flex flex-wrap items-center justify-between gap-3.5 rounded-20 border border-border bg-card px-6 py-5">
      <div className="grid max-w-140 gap-1">
        <h2 className="text-15 font-extrabold">{t("monobank.webhook.title")}</h2>

        <p className="text-13 leading-normal text-muted-foreground">
          {t(
            state === "repair_failed"
              ? "monobank.webhook.textLost"
              : state === "repaired"
                ? "monobank.webhook.textRepaired"
                : on
                  ? "monobank.webhook.textOn"
                  : "monobank.webhook.textOff",
          )}
        </p>
      </div>

      <Pill tone={on ? "ok" : "warn"}>
        {t(on ? "monobank.webhook.on" : "monobank.webhook.off")}
      </Pill>
    </section>
  );
}
