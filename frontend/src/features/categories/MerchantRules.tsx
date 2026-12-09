import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Category } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ConfirmButton } from "@/components/ConfirmButton.tsx";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { invalidateMoney } from "@/features/transactions/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { categoryName } from "./category-names.ts";
import { merchantRulesQueryKey, merchantRulesQueryOptions } from "./queries.ts";

export function MerchantRules({ categories }: { categories: readonly Category[] }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const rules = useQuery(merchantRulesQueryOptions(api));

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteMerchantRule(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: merchantRulesQueryKey }),
  });

  const rerun = useMutation({
    mutationFn: () => api.reclassifyAll(),
    onSuccess: () => invalidateMoney(queryClient),
  });

  const failure = rules.error ?? remove.error ?? rerun.error;

  const nameOf = (id: string) => {
    const category = categories.find((candidate) => candidate.id === id);

    return category ? categoryName(category, t) : t("categories.none");
  };

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <h2>{t("categories.rules.title")}</h2>
        </CardTitle>
      </CardHeader>

      <CardContent className="grid gap-3">
        {rules.data?.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("categories.rules.empty")}</p>
        ) : null}

        <ul className="divide-y">
          {rules.data?.map((rule) => (
            <li key={rule.id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="mr-auto break-all">
                {rule.merchant_key} → {nameOf(rule.category_id)}
              </span>

              <ConfirmButton
                label={t("common.delete")}
                question={t("categories.rules.deleteConfirm")}
                disabled={remove.isPending}
                onConfirm={() => remove.mutate(rule.id)}
              />
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={rerun.isPending}
            onClick={() => rerun.mutate()}
          >
            {t("categories.rules.rerun")}
          </Button>

          {rerun.data ? (
            <output className="text-sm text-muted-foreground">
              {t("categories.rules.updated", { total: rerun.data.updated_count })}
            </output>
          ) : null}
        </div>

        {failure ? <ErrorNotice message={errorMessageKey(failure)} /> : null}
      </CardContent>
    </Card>
  );
}
