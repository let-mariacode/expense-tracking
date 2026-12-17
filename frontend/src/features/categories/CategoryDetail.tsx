import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { MerchantRule } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ConfirmDialog } from "@/components/ui/confirm-dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { cn } from "@/lib/utils.ts";
import { invalidateMoney } from "@/features/transactions/queries.ts";
import { categoriesQueryKey, merchantRulesQueryKey } from "./queries.ts";
import type { CategoryRowData } from "./view.ts";

/** The colour square with a category's initials. */
export function CategoryAvatar(props: { row: CategoryRowData; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-13 font-extrabold",
        props.row.avatar,
        props.className,
      )}
    >
      {props.row.initials}
    </span>
  );
}

/** Merchant rules of one category, with the delete button of each and the note under them. */
export function RulesList(props: {
  /** The category new rules are made for. */
  categoryId: string;
  rules: readonly MerchantRule[];
  mobile: boolean;
  failed: boolean;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const [deleting, setDeleting] = useState<MerchantRule>();
  const [merchant, setMerchant] = useState("");

  const add = useMutation({
    mutationFn: (name: string) => api.createMerchantRuleByName(name, props.categoryId),

    onSuccess: async () => {
      setMerchant("");

      await Promise.all([
        invalidateMoney(queryClient),
        queryClient.invalidateQueries({ queryKey: merchantRulesQueryKey }),
        queryClient.invalidateQueries({ queryKey: categoriesQueryKey }),
      ]);
    },
  });

  function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (merchant.trim()) add.mutate(merchant.trim());
  }

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteMerchantRule(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: merchantRulesQueryKey }),
  });

  return (
    <div className="grid gap-2.5">
      {props.rules.length === 0 ? (
        <p className="text-13 leading-normal text-muted-soft">{t("categories.detail.noRules")}</p>
      ) : (
        <ul className="grid gap-2">
          {props.rules.map((rule) => (
            <li key={rule.id} className="flex items-center gap-3 rounded-12 bg-field px-3 py-2.5">
              <span className="min-w-0 flex-1 truncate text-14 font-bold">{rule.merchant_key}</span>

              <span className="text-12 text-muted-soft">{t(`categories.detail.${rule.kind}`)}</span>

              <button
                type="button"
                aria-label={t("categories.detail.deleteRule")}
                onClick={() => setDeleting(rule)}
                className={cn(
                  "flex items-center justify-center rounded-8 text-muted-foreground hover:bg-hover-soft focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring",
                  props.mobile ? "-m-2 mr-0 -ml-0 size-11" : "size-8",
                )}
              >
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={onAdd} className="flex gap-2">
        <Input
          aria-label={t("categories.detail.merchantName")}
          placeholder={t("categories.detail.merchantPlaceholder")}
          value={merchant}
          onChange={(event) => setMerchant(event.target.value)}
        />

        <Button type="submit" variant="secondary" disabled={add.isPending || !merchant.trim()}>
          {t("categories.detail.addRule")}
        </Button>
      </form>

      {add.isError ? <ErrorNotice message={errorMessageKey(add.error)} /> : null}

      {props.failed ? <ErrorNotice message="categories.loadError" /> : null}

      {remove.isError ? <ErrorNotice message={errorMessageKey(remove.error)} /> : null}

      <p className="text-13 leading-normal text-muted-soft">{t("categories.detail.note")}</p>

      <ConfirmDialog
        open={deleting !== undefined}
        onOpenChange={(open) => !open && setDeleting(undefined)}
        title={t("categories.detail.deleteRuleTitle")}
        description={t("categories.rules.deleteConfirm")}
        confirmLabel={t("common.delete")}
        presentation={props.mobile ? "sheet" : "dialog"}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
      />
    </div>
  );
}

/** Rename and delete of a user's own category (a built-in one has neither). */
export function CategoryActions(props: {
  row: CategoryRowData;
  mobile: boolean;
  onDeleted(): void;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const { category, name } = props.row;
  const [draft, setDraft] = useState<string>();
  const [confirming, setConfirming] = useState(false);

  const rename = useMutation({
    mutationFn: (next: string) => api.renameCategory(category.id, next),

    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: categoriesQueryKey });

      setDraft(undefined);
    },
  });

  const remove = useMutation({
    mutationFn: () => api.deleteCategory(category.id),

    // Its transactions are now uncategorized.
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: categoriesQueryKey }),
        queryClient.invalidateQueries({ queryKey: ["transactions"] }),
        queryClient.invalidateQueries({ queryKey: ["analytics"] }),
        queryClient.invalidateQueries({ queryKey: merchantRulesQueryKey }),
      ]);

      props.onDeleted();
    },
  });

  if (category.is_system) return null;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (draft?.trim()) rename.mutate(draft.trim());
  }

  const failure = rename.error ?? remove.error;

  return (
    <div className="grid gap-2.5">
      {draft === undefined ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => setDraft(name)}>
            {t("categories.detail.rename")}
          </Button>

          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={remove.isPending}
            onClick={() => setConfirming(true)}
          >
            {t("categories.detail.delete")}
          </Button>
        </div>
      ) : (
        <form className="flex gap-2" onSubmit={onSubmit}>
          <Input
            aria-label={t("categories.name")}
            value={draft}
            maxLength={50}
            onChange={(event) => setDraft(event.target.value)}
          />

          <Button type="submit" size="sm" disabled={!draft.trim() || rename.isPending}>
            {t("common.save")}
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              rename.reset();
              setDraft(undefined);
            }}
          >
            {t("common.cancel")}
          </Button>
        </form>
      )}

      {failure ? <ErrorNotice message={errorMessageKey(failure)} /> : null}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("categories.detail.deleteTitle")}
        description={t("categories.detail.deleteDescription")}
        confirmLabel={t("common.delete")}
        presentation={props.mobile ? "sheet" : "dialog"}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
