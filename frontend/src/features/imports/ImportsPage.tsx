import { useRef, useState, type DragEvent, type FormEvent } from "react";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileText, Loader2 } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import { useTranslation } from "react-i18next";

import { bankFormatSchema, type BankFormat, type Import } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { useLayout } from "@/app/layouts/use-layout.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { Label } from "@/components/ui/label.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { walletsQueryOptions } from "@/features/wallets/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { cn } from "@/lib/utils.ts";

import { GenericMappingFields } from "./GenericMappingFields.tsx";
import { ImportResult } from "./ImportResult.tsx";
import { buildMapping, emptyMappingForm, type MappingForm } from "./mapping.ts";
import { blankDraft, completeMapping, type PdfDraft } from "./pdf-draft.ts";
import { PdfPreview } from "./PdfPreview.tsx";
import { importsQueryKey, importsQueryOptions } from "./queries.ts";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const EXTENSION = /\.(csv|xlsx|pdf)$/i;

const CARD = "rounded-24 border border-border bg-card";

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring";

export function ImportsPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();

  const mobile = useLayout() === "mobile";

  const wallets = useQuery(walletsQueryOptions(api));
  const recent = useQuery(importsQueryOptions(api));

  const [walletId, setWalletId] = useState("");
  const [format, setFormat] = useState<BankFormat>("privatbank");
  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<MappingForm>(emptyMappingForm);
  const [invalid, setInvalid] = useState<TranslationKey>();
  const [shownId, setShownId] = useState<string>();
  const [inputKey, setInputKey] = useState(0);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // What the user changed in the preview of a PDF; until then the server's reading stands.
  const [pdfDraft, setPdfDraft] = useState<PdfDraft>();
  const [headerLine, setHeaderLine] = useState<number>();

  const activeWallets = wallets.data?.filter(
    (wallet) => !wallet.archived && wallet.source !== "monobank",
  );

  const previewWallet = (
    activeWallets?.find((wallet) => wallet.id === walletId) ?? activeWallets?.[0]
  )?.id;

  const isPdf =
    format === "generic" &&
    file !== null &&
    /\.pdf$/i.test(file.name) &&
    file.size > 0 &&
    file.size <= MAX_FILE_BYTES;

  const chosen = pdfDraft ? completeMapping(pdfDraft) : undefined;

  const preview = useQuery({
    queryKey: [
      "pdf-preview",
      previewWallet,
      file?.name,
      file?.size,
      file?.lastModified,
      headerLine,
      chosen,
    ],
    enabled: isPdf && previewWallet !== undefined,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    retry: false,

    queryFn: () =>
      api.previewStatement({
        walletId: previewWallet ?? "",
        file: file as File,
        mapping: chosen,
        headerLine,
      }),
  });

  const forgetPreview = () => {
    setPdfDraft(undefined);
    setHeaderLine(undefined);
  };

  const upload = useMutation({
    mutationFn: (input: Parameters<typeof api.uploadStatement>[0]) => api.uploadStatement(input),

    onSuccess: async (created) => {
      setShownId(created.id);
      setFile(null);
      setInputKey((key) => key + 1);

      await queryClient.invalidateQueries({ queryKey: importsQueryKey });
    },
  });

  if (wallets.isPending) {
    return (
      <div aria-hidden className="grid gap-5">
        <Skeleton className="h-10 w-72 rounded-12" />

        <Skeleton className="h-96 rounded-24" />
      </div>
    );
  }

  if (wallets.isError) {
    return (
      <ErrorCard
        title={t("wallets.loadError")}
        actions={
          <Button variant="secondary" onClick={() => void wallets.refetch()}>
            {t("common.retry")}
          </Button>
        }
      >
        {t(errorMessageKey(wallets.error))}
      </ErrorCard>
    );
  }

  const title = (
    <h1 className={cn("font-extrabold tracking-brand", mobile ? "text-26" : "text-28")}>
      {t("imports.title")}
    </h1>
  );

  const active = wallets.data.filter((wallet) => !wallet.archived && wallet.source !== "monobank");

  if (active.length === 0) {
    return (
      <div className="grid gap-3">
        {title}

        <p className="text-14 text-muted-foreground">{t("imports.needWallet")}</p>

        <Link
          to="/wallets"
          className="text-14 font-bold text-accent-text underline underline-offset-4"
        >
          {t("transactions.goToWallets")}
        </Link>
      </div>
    );
  }

  const selected = active.find((wallet) => wallet.id === walletId) ?? active[0];

  function choose(next: File | null | undefined) {
    if (!next) return;

    setFile(next);
    forgetPreview();
    setInvalid(undefined);
    upload.reset();
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files[0]);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    upload.reset();

    if (!file) return setInvalid("imports.fileRequired");

    if (!EXTENSION.test(file.name)) return setInvalid("imports.fileTypeInvalid");

    if (file.size === 0) return setInvalid("imports.fileEmpty");

    if (file.size > MAX_FILE_BYTES) return setInvalid("imports.fileTooLarge");

    let built: ReturnType<typeof buildMapping> | undefined;

    if (isPdf) {
      const found = preview.data?.mapping;

      // The figures on screen must be those of what is sent: wait for a change to be read.
      if (!found || preview.isFetching || (pdfDraft && !chosen)) {
        return setInvalid("imports.pdf.incomplete");
      }

      built = { ok: true, mapping: found };
    } else if (format === "generic") {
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
  const previewError = isPdf && preview.isError ? uploadErrorKey(preview.error) : undefined;
  const error = invalid ?? serverError ?? previewError;

  const formatChips = (
    <ToggleGroup.Root
      type="single"
      value={format}
      aria-label={t("imports.format")}
      onValueChange={(next) => {
        if (next) {
          setFormat(bankFormatSchema.parse(next));
          forgetPreview();
        }
      }}
      className={cn("flex gap-2", mobile ? "flex-col" : "flex-wrap")}
    >
      {bankFormatSchema.options.map((option) => (
        <ToggleGroup.Item
          key={option}
          value={option}
          className={cn(
            "min-h-12 rounded-12 text-14 transition-colors",
            FOCUS,
            mobile ? "px-4 text-left" : "flex-[1_1_8.75rem] px-3",
            format === option
              ? "border-thick border-primary bg-accent-from/10 font-bold text-selected-foreground"
              : "border border-border bg-field font-semibold text-chip-foreground hover:border-border-hover",
          )}
        >
          {t(`imports.formats.${option}`)}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );

  const fileZone = (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "flex items-center gap-4 border-thick border-dashed border-accent-from",
        mobile ? "rounded-16 p-4" : "rounded-18 p-5",
        dragging ? "bg-accent-from/12" : "bg-accent-from/6",
      )}
    >
      <span
        aria-hidden
        className="flex size-12 shrink-0 items-center justify-center rounded-14 bg-accent-from/16 text-accent-icon"
      >
        <FileText className="size-6" strokeWidth={2} />
      </span>

      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className={cn("truncate font-bold", mobile ? "text-14" : "text-15")}>
          {file ? file.name : t("imports.fileEmptyTitle")}
        </span>

        <span className={cn("text-muted-foreground", mobile ? "text-12" : "text-13")}>
          {file
            ? t("imports.fileNote", { size: sizeLabel(file.size, t) })
            : t("imports.fileEmptyHintPdf")}
        </span>
      </span>

      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        className={cn("shrink-0 rounded-10 px-2 py-1 text-13 font-bold text-accent-text", FOCUS)}
      >
        {file ? t("imports.replace") : t("imports.choose")}
      </button>

      <input
        key={inputKey}
        ref={fileInput}
        id="import-file"
        type="file"
        accept=".csv,.xlsx,.pdf"
        aria-label={t("imports.file")}
        className="sr-only"
        onChange={(event) => choose(event.target.files?.[0])}
      />
    </div>
  );

  const form = (
    <form className="grid gap-5" onSubmit={onSubmit} noValidate>
      {mobile ? null : <h2 className="text-18 font-extrabold">{t("imports.uploadTitle")}</h2>}

      <div className="grid content-start gap-1.5">
        <Label htmlFor="import-wallet">{t("imports.wallet")}</Label>

        <NativeSelect
          id="import-wallet"
          className="w-full"
          fieldClassName="h-11.5 rounded-12 border-border bg-field px-3.5 text-15 font-semibold"
          value={selected?.id ?? ""}
          onChange={(event) => {
            setWalletId(event.target.value);
            forgetPreview();
          }}
        >
          {active.map((wallet) => (
            <NativeSelectOption key={wallet.id} value={wallet.id}>
              {wallet.name} · {wallet.currency}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="grid gap-2">
        <span className="text-13 font-semibold text-muted-foreground">{t("imports.format")}</span>

        {formatChips}

        <p className={cn("leading-normal text-muted-soft", mobile ? "text-12" : "text-13")}>
          {t(`imports.formatHints.${format}`)}
        </p>
      </div>

      {format === "generic" && !isPdf ? (
        <GenericMappingFields value={mapping} onChange={setMapping} />
      ) : null}

      {selected ? (
        <p className="text-13 leading-normal text-muted-soft">
          {t("imports.currencyNote", { currency: selected.currency })}
        </p>
      ) : null}

      {fileZone}

      {isPdf && preview.data ? (
        <PdfPreview
          preview={preview.data}
          draft={pdfDraft ?? preview.data.mapping ?? blankDraft}
          onDraft={(next) => {
            setPdfDraft(next);
            setInvalid(undefined);
          }}
          onHeaderLine={(line) => {
            setPdfDraft(undefined);
            setHeaderLine(line);
          }}
        />
      ) : null}

      {error ? (
        <ErrorNotice
          {...(serverError ? { title: "imports.status.failed" as const } : {})}
          message={error}
        />
      ) : null}

      <Button
        type="submit"
        size="lg"
        className="h-12.5 w-full font-extrabold"
        disabled={upload.isPending || (isPdf && preview.isFetching)}
      >
        {upload.isPending || (isPdf && preview.isFetching) ? (
          <>
            <Loader2 aria-hidden className="size-4 animate-spin" />

            <output>{t(upload.isPending ? "imports.uploading" : "imports.pdf.reading")}</output>
          </>
        ) : (
          t("imports.upload")
        )}
      </Button>
    </form>
  );

  const startAnother = () => {
    setShownId(undefined);
    setFile(null);
    upload.reset();
  };

  const mainCard = (
    <section
      className={cn(
        "grid content-start",
        mobile
          ? shownId
            ? "gap-4"
            : "gap-4 rounded-22 border border-border bg-card p-4.5"
          : `${CARD} flex-[3_1_32.5rem] gap-5 p-6`,
      )}
    >
      {shownId ? (
        <ImportResult key={shownId} importId={shownId} compact={mobile} onAnother={startAnother} />
      ) : (
        form
      )}
    </section>
  );

  if (mobile) {
    return (
      <div className="grid gap-4">
        <div className="grid gap-2">
          {shownId ? null : title}

          {shownId ? null : (
            <p className="text-13 text-muted-foreground">{t("imports.introShort")}</p>
          )}
        </div>

        {mainCard}
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        {title}

        <p className="max-w-190 text-14 leading-normal text-muted-foreground">
          {t("imports.intro")}
        </p>
      </div>

      <div className="flex flex-wrap items-start gap-5">
        {mainCard}

        <div className="grid min-w-70 flex-[2_1_18.75rem] gap-5">
          <RecentImports
            imports={recent.data}
            failed={recent.isError}
            language={i18n.language}
            shownId={shownId}
            onShow={setShownId}
            onRetry={() => void recent.refetch()}
          />

          <Tips />
        </div>
      </div>
    </div>
  );
}

function sizeLabel(
  bytes: number,
  t: (key: "imports.sizeKb" | "imports.sizeMb", o: { n: string }) => string,
) {
  return bytes < 1024 * 1024
    ? t("imports.sizeKb", { n: String(Math.max(1, Math.round(bytes / 1024))) })
    : t("imports.sizeMb", { n: (bytes / (1024 * 1024)).toFixed(1) });
}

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
  server_busy: "imports.errors.server_busy",
  invalid_upload: "imports.errors.invalid_upload",
  import_quota: "imports.errors.import_quota",
  pdf_no_text: "imports.failure.pdf_no_text",
  pdf_encrypted: "imports.failure.pdf_encrypted",
  invalid_pdf: "imports.failure.invalid_pdf",
  too_many_pages: "imports.failure.too_many_pages",
  too_many_rows: "imports.failure.too_many_rows",
  layout_not_recognized: "imports.failure.layout_not_recognized",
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
    <section className={cn(CARD, "grid content-start gap-1.5 p-6")}>
      <h2 className="mb-2 text-18 font-extrabold">{t("imports.recentTitle")}</h2>

      <ul>
        {props.imports.map((item) => (
          <li key={item.id} className="border-t border-sidebar-border first:border-t-0">
            <button
              type="button"
              aria-pressed={item.id === props.shownId}
              onClick={() => props.onShow(item.id)}
              className={cn(
                "grid w-full gap-1 rounded-10 py-3 text-left hover:bg-row-hover aria-pressed:bg-row-selected",
                FOCUS,
              )}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate text-14 font-bold">{item.original_filename}</span>

                <span className="shrink-0 text-12 text-muted-soft">
                  {new Date(item.created_at).toLocaleDateString(props.language, {
                    day: "numeric",
                    month: "short",
                  })}
                </span>
              </span>

              <span className="text-13 text-muted-foreground">
                {item.status === "completed"
                  ? t("imports.summary", {
                      imported: item.imported_count,
                      duplicates: item.duplicates_skipped,
                      count: item.error_count,
                    })
                  : t(`imports.status.${item.status}`)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TIPS = ["full", "currency", "categories"] as const;

function Tips() {
  const { t } = useTranslation();

  return (
    <section className={cn(CARD, "grid content-start gap-3.5 p-6")}>
      <h2 className="text-18 font-extrabold">{t("imports.tipsTitle")}</h2>

      <ul className="grid gap-3.5">
        {TIPS.map((tip) => (
          <li key={tip} className="flex gap-3">
            <span
              aria-hidden
              className="flex size-5.5 shrink-0 items-center justify-center rounded-pill bg-accent-from/14 text-12 font-extrabold text-accent-icon"
            >
              ✓
            </span>

            <span className="grid gap-0.5">
              <span className="text-14 font-bold">{t(`imports.tips.${tip}.title`)}</span>

              <span className="text-13 leading-normal text-muted-foreground">
                {t(`imports.tips.${tip}.text`)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
