import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { bankFormatSchema, type BankFormat, type Import } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { walletsQueryOptions } from "@/features/wallets/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { GenericMappingFields } from "./GenericMappingFields.tsx";
import { ImportResult } from "./ImportResult.tsx";
import { buildMapping, emptyMappingForm, type MappingForm } from "./mapping.ts";
import { importsQueryKey, importsQueryOptions } from "./queries.ts";

/** The most the backend takes. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const EXTENSION = /\.(csv|xlsx)$/i;

export function ImportsPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();

  const wallets = useQuery(walletsQueryOptions(api));
  const recent = useQuery(importsQueryOptions(api));

  const [walletId, setWalletId] = useState("");
  const [format, setFormat] = useState<BankFormat>("privatbank");
  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<MappingForm>(emptyMappingForm);
  const [invalid, setInvalid] = useState<TranslationKey>();
  const [shownId, setShownId] = useState<string>();
  const [inputKey, setInputKey] = useState(0);

  const upload = useMutation({
    mutationFn: (input: Parameters<typeof api.uploadStatement>[0]) => api.uploadStatement(input),

    onSuccess: async (created) => {
      setShownId(created.id);
      setFile(null);
      // A new file input: browsers do not let a script clear the chosen file.
      setInputKey((key) => key + 1);

      await queryClient.invalidateQueries({ queryKey: importsQueryKey });
    },
  });

  if (wallets.isPending) {
    return <output className="block text-sm text-muted-foreground">{t("wallets.loading")}</output>;
  }

  if (wallets.isError) {
    return (
      <ErrorNotice
        message="wallets.loadError"
        detail={errorMessageKey(wallets.error)}
        onRetry={() => void wallets.refetch()}
      />
    );
  }

  const active = wallets.data.filter((wallet) => !wallet.archived && wallet.source !== "monobank");

  if (active.length === 0) {
    return (
      <div className="grid gap-3">
        <h1 className="text-xl font-semibold">{t("imports.title")}</h1>

        <p className="text-sm text-muted-foreground">{t("imports.needWallet")}</p>

        <Link to="/wallets" className="text-sm underline underline-offset-4">
          {t("transactions.goToWallets")}
        </Link>
      </div>
    );
  }

  const selected = active.find((wallet) => wallet.id === walletId) ?? active[0];

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    upload.reset();

    if (!file) return setInvalid("imports.fileRequired");

    if (!EXTENSION.test(file.name)) return setInvalid("imports.fileTypeInvalid");

    if (file.size === 0) return setInvalid("imports.fileEmpty");

    if (file.size > MAX_FILE_BYTES) return setInvalid("imports.fileTooLarge");

    let built: ReturnType<typeof buildMapping> | undefined;

    if (format === "generic") {
      built = buildMapping(mapping);

      if (!built.ok) return setInvalid(built.error);
    }

    setInvalid(undefined);

    upload.mutate({
      walletId: selected?.id ?? "",
      format,
      file,
      ...(built?.ok ? { mapping: built.mapping } : {}),
    });
  }

  const serverError = upload.isError ? uploadErrorKey(upload.error) : undefined;
  const error = invalid ?? serverError;

  return (
    <div className="grid gap-6">
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t("imports.title")}</h1>

        <p className="text-sm text-muted-foreground">{t("imports.intro")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("imports.uploadTitle")}</h2>
          </CardTitle>
        </CardHeader>

        <CardContent>
          <form className="grid gap-4" onSubmit={onSubmit} noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="import-wallet" label={t("imports.wallet")}>
                <NativeSelect
                  id="import-wallet"
                  className="w-full"
                  value={selected?.id ?? ""}
                  onChange={(event) => setWalletId(event.target.value)}
                >
                  {active.map((wallet) => (
                    <NativeSelectOption key={wallet.id} value={wallet.id}>
                      {wallet.name} · {wallet.currency}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>

              <Field
                id="import-format"
                label={t("imports.format")}
                hint={t(`imports.formatHints.${format}`)}
              >
                <NativeSelect
                  id="import-format"
                  className="w-full"
                  value={format}
                  onChange={(event) => setFormat(bankFormatSchema.parse(event.target.value))}
                >
                  {bankFormatSchema.options.map((option) => (
                    <NativeSelectOption key={option} value={option}>
                      {t(`imports.formats.${option}`)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            {selected ? (
              <p className="text-xs text-muted-foreground">
                {t("imports.currencyNote", { currency: selected.currency })}
              </p>
            ) : null}

            {format === "generic" ? (
              <GenericMappingFields value={mapping} onChange={setMapping} />
            ) : null}

            <Field id="import-file" label={t("imports.file")} hint={t("imports.fileHint")}>
              <input
                key={inputKey}
                id="import-file"
                type="file"
                accept=".csv,.xlsx"
                className="text-sm"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </Field>

            {error ? <ErrorNotice message={error} /> : null}

            <div>
              <Button type="submit" disabled={upload.isPending}>
                {upload.isPending ? t("imports.uploading") : t("imports.upload")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {shownId ? <ImportResult key={shownId} importId={shownId} /> : null}

      <RecentImports
        imports={recent.data}
        failed={recent.isError}
        language={i18n.language}
        shownId={shownId}
        onShow={setShownId}
        onRetry={() => void recent.refetch()}
      />
    </div>
  );
}

/** Messages for upload failures the backend reports with its own codes. */
const UPLOAD_ERRORS: Record<string, TranslationKey> = {
  file_too_large: "imports.errors.file_too_large",
  unsupported_file_type: "imports.errors.unsupported_file_type",
  file_content_mismatch: "imports.errors.file_content_mismatch",
  pdf_not_supported: "imports.errors.pdf_not_supported",
  empty_file: "imports.fileEmpty",
  mapping_required: "imports.errors.mapping_invalid",
  invalid_mapping: "imports.errors.mapping_invalid",
  mapping_not_allowed: "imports.errors.mapping_invalid",
  queue_unavailable: "imports.errors.queue_unavailable",
  invalid_upload: "imports.errors.invalid_upload",
};

function uploadErrorKey(error: unknown): TranslationKey {
  const code = (error as { code?: string }).code;

  return (code ? UPLOAD_ERRORS[code] : undefined) ?? errorMessageKey(error);
}

function RecentImports(props: {
  imports: Import[] | undefined;
  failed: boolean;
  language: string;
  shownId: string | undefined;
  onShow: (id: string) => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation();

  if (props.failed) {
    return <ErrorNotice message="imports.loadError" onRetry={props.onRetry} />;
  }

  if (!props.imports || props.imports.length === 0) return null;

  return (
    <section className="grid gap-2">
      <h2 className="text-lg font-semibold">{t("imports.recentTitle")}</h2>

      <ul className="grid gap-2">
        {props.imports.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-background p-3 text-sm ring-1 ring-foreground/10"
          >
            <span className="font-medium">{item.original_filename}</span>

            <span className="text-muted-foreground">
              {new Date(item.created_at).toLocaleString(props.language)}
            </span>

            <span>{t(`imports.status.${item.status}`)}</span>

            {item.status === "completed" ? (
              <span className="text-muted-foreground">
                {t("imports.summary", {
                  imported: item.imported_count,
                  duplicates: item.duplicates_skipped,
                  errors: item.error_count,
                })}
              </span>
            ) : null}

            {item.id === props.shownId ? null : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="ml-auto"
                onClick={() => props.onShow(item.id)}
              >
                {t("imports.details")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
