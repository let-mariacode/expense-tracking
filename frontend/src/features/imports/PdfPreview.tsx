import { useTranslation } from "react-i18next";

import type { PdfPreview as Preview } from "@/api/schemas.ts";
import { Field } from "@/components/Field.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { cn } from "@/lib/utils.ts";

import { assignColumn, COLUMN_ROLES, columnNumber, type PdfDraft } from "./pdf-draft.ts";

const DATE_FORMATS = ["ISO", "DD.MM.YYYY", "DD/MM/YYYY", "MM/DD/YYYY"] as const;

const DATE_FORMAT_KEY = {
  ISO: "iso",
  "DD.MM.YYYY": "dotDayFirst",
  "DD/MM/YYYY": "slashDayFirst",
  "MM/DD/YYYY": "slashMonthFirst",
} as const;

const SELECT = "h-11 rounded-12 border-border bg-card px-3 text-14 font-semibold";

export function PdfPreview(props: {
  preview: Preview;
  draft: PdfDraft;
  onDraft: (draft: PdfDraft) => void;
  onHeaderLine: (line: number) => void;
}) {
  const { t } = useTranslation();

  const { preview, draft, onDraft } = props;
  const { columns, balance } = preview;

  const mismatched = new Map(balance.mismatches.map((item) => [item.row_number, item]));

  const headerSelect = (
    <Field
      id="pdf-header-line"
      label={t("imports.pdf.headerLine")}
      hint={t("imports.pdf.headerLineHint")}
    >
      <NativeSelect
        id="pdf-header-line"
        className="w-full"
        fieldClassName={SELECT}
        value={preview.header_line ?? ""}
        onChange={(event) => {
          if (event.target.value) props.onHeaderLine(Number(event.target.value));
        }}
      >
        <NativeSelectOption value="">{t("imports.pdf.chooseLine")}</NativeSelectOption>

        {preview.lines.map((cells, index) => (
          // Lines have no identity of their own: their number is what is chosen.
          <NativeSelectOption key={index} value={index + 1}>
            {`${index + 1}. ${cells.join(" · ").slice(0, 80)}`}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  );

  if (preview.header_line === null) {
    return (
      <fieldset className="grid gap-4 rounded-16 border border-border bg-field p-4">
        <legend className="sr-only">{t("imports.pdf.title")}</legend>

        <p role="alert" className="text-13 font-bold">
          {t("imports.pdf.noHeader")}
        </p>

        {headerSelect}
      </fieldset>
    );
  }

  return (
    <fieldset className="grid min-w-0 gap-4 rounded-16 border border-border bg-field p-4">
      <legend className="sr-only">{t("imports.pdf.title")}</legend>

      <p className="text-13 leading-normal text-muted-soft">
        {t(preview.template_used ? "imports.pdf.templateUsed" : "imports.pdf.intro")}
      </p>

      {headerSelect}

      <div className="grid gap-3 sm:grid-cols-3">
        {COLUMN_ROLES.map((role) => (
          <Field key={role} id={`pdf-${role}`} label={t(`imports.pdf.roles.${role}`)}>
            <NativeSelect
              id={`pdf-${role}`}
              className="w-full"
              fieldClassName={SELECT}
              value={columnNumber(draft[role], columns) ?? ""}
              onChange={(event) =>
                onDraft(
                  assignColumn(
                    draft,
                    role,
                    event.target.value ? Number(event.target.value) : undefined,
                  ),
                )
              }
            >
              <NativeSelectOption value="">{t("imports.pdf.none")}</NativeSelectOption>

              {columns.map((name, index) => (
                <NativeSelectOption key={index} value={index + 1}>
                  {name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        ))}

        <Field id="pdf-date-format" label={t("imports.mapping.dateFormat")}>
          <NativeSelect
            id="pdf-date-format"
            className="w-full"
            fieldClassName={SELECT}
            value={draft.date_format ?? "DD.MM.YYYY"}
            onChange={(event) =>
              onDraft({
                ...draft,
                date_format:
                  DATE_FORMATS.find((format) => format === event.target.value) ?? "DD.MM.YYYY",
              })
            }
          >
            {DATE_FORMATS.map((format) => (
              <NativeSelectOption key={format} value={format}>
                {t(`imports.mapping.dateFormats.${DATE_FORMAT_KEY[format]}`)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>

      {draft.amount === undefined ? null : (
        <label className="flex items-center gap-2 text-14">
          <input
            type="checkbox"
            checked={draft.invert_sign ?? false}
            onChange={(event) => onDraft({ ...draft, invert_sign: event.target.checked })}
          />

          {t("imports.mapping.invertSign")}
        </label>
      )}

      {preview.mapping === null ? (
        <p role="alert" className="text-13 font-bold">
          {t("imports.pdf.incomplete")}
        </p>
      ) : (
        <p className="text-13 text-muted-foreground">
          {t("imports.pdf.found", { count: preview.total_rows })}
          {preview.error_count > 0
            ? ` ${t("imports.pdf.rowErrors", { count: preview.error_count })}`
            : ""}
        </p>
      )}

      {balance.mismatch_count > 0 ? (
        <div role="alert" className="grid gap-1 rounded-12 border border-destructive p-3 text-13">
          <p className="font-bold">
            {t("imports.pdf.mismatch", { count: balance.mismatch_count })}
          </p>

          <ul>
            {balance.mismatches.slice(0, 5).map((item) => (
              <li key={item.row_number}>
                {t("imports.pdf.mismatchRow", {
                  row: item.row_number - 1,
                  expected: item.expected,
                  actual: item.actual,
                })}
              </li>
            ))}
          </ul>
        </div>
      ) : balance.checked > 0 ? (
        <p className="text-13 text-muted-foreground">{t("imports.pdf.balanceOk")}</p>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-12">
          <caption className="sr-only">{t("imports.pdf.table")}</caption>

          <thead>
            <tr>
              <th scope="col" className="p-1.5">
                №
              </th>

              {columns.map((name, index) => (
                <th key={index} scope="col" className="p-1.5 font-bold">
                  {name}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {preview.rows.map((row) => {
              const wrong = mismatched.has(row.row_number) || row.error !== null;

              return (
                <tr
                  key={row.row_number}
                  {...(wrong ? { "data-wrong": true } : {})}
                  className={cn("border-t border-border", wrong && "bg-destructive/10")}
                >
                  <td className="p-1.5 text-muted-soft">{row.row_number - 1}</td>

                  {row.cells.map((cell, index) => (
                    <td key={index} className="p-1.5 align-top">
                      {cell}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </fieldset>
  );
}
