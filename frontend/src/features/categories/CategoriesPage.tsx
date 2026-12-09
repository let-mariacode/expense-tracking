import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { categoryKindSchema, type Category, type CategoryKind } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ConfirmButton } from "@/components/ConfirmButton.tsx";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { categoryName } from "./category-names.ts";
import { MerchantRules } from "./MerchantRules.tsx";
import { categoriesQueryKey, categoriesQueryOptions } from "./queries.ts";

export function CategoriesPage() {
  const api = useApi();
  const { t } = useTranslation();
  const categories = useQuery(categoriesQueryOptions(api));

  if (categories.isPending) {
    return (
      <output className="block text-sm text-muted-foreground">{t("categories.loading")}</output>
    );
  }

  if (categories.isError) {
    return (
      <ErrorNotice
        message="categories.loadError"
        detail={errorMessageKey(categories.error)}
        onRetry={() => void categories.refetch()}
      />
    );
  }

  return (
    <div className="grid gap-6">
      <h1 className="text-xl font-semibold">{t("categories.title")}</h1>

      <NewCategoryForm />

      <MerchantRules categories={categories.data} />

      <div className="grid items-start gap-4 sm:grid-cols-2">
        {categoryKindSchema.options.toReversed().map((kind) => (
          <Card key={kind} size="sm">
            <CardHeader>
              <CardTitle>
                <h2>{t(`categories.groups.${kind}`)}</h2>
              </CardTitle>
            </CardHeader>

            <CardContent>
              <ul className="divide-y">
                {categories.data
                  .filter((category) => category.kind === kind)
                  .map((category) => (
                    <CategoryRow key={category.id} category={category} />
                  ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function NewCategoryForm() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [name, setName] = useState("");
  const [kind, setKind] = useState<CategoryKind>("expense");

  const create = useMutation({
    mutationFn: () => api.createCategory({ name: name.trim(), kind }),

    onSuccess: async () => {
      setName("");

      await queryClient.invalidateQueries({ queryKey: categoriesQueryKey });
    },
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (name.trim()) create.mutate();
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <h2>{t("categories.create")}</h2>
        </CardTitle>
      </CardHeader>

      <CardContent>
        <form className="grid gap-3" onSubmit={onSubmit}>
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
            <Field id="category-name" label={t("categories.name")}>
              <Input
                id="category-name"
                value={name}
                maxLength={50}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>

            <Field id="category-kind" label={t("categories.kind")}>
              <NativeSelect
                id="category-kind"
                className="w-full"
                value={kind}
                onChange={(event) => setKind(categoryKindSchema.parse(event.target.value))}
              >
                {categoryKindSchema.options.toReversed().map((option) => (
                  <NativeSelectOption key={option} value={option}>
                    {t(`categories.kinds.${option}`)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>

            <Button type="submit" disabled={!name.trim() || create.isPending}>
              {t("common.add")}
            </Button>
          </div>

          {create.isError ? <ErrorNotice message={errorMessageKey(create.error)} /> : null}
        </form>
      </CardContent>
    </Card>
  );
}

function CategoryRow({ category }: { category: Category }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [draft, setDraft] = useState<string>();

  const rename = useMutation({
    mutationFn: (name: string) => api.renameCategory(category.id, name),

    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: categoriesQueryKey });

      setDraft(undefined);
    },
  });

  const remove = useMutation({
    mutationFn: () => api.deleteCategory(category.id),

    // Its transactions are now uncategorized.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: categoriesQueryKey }),
        queryClient.invalidateQueries({ queryKey: ["transactions"] }),
        queryClient.invalidateQueries({ queryKey: ["merchant-rules"] }),
      ]),
  });

  const name = categoryName(category, t);
  const failure = rename.error ?? remove.error;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (draft?.trim()) rename.mutate(draft.trim());
  }

  return (
    <li className="grid gap-2 py-2">
      {draft === undefined ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-auto">{name}</span>

          {category.is_system ? (
            <span className="text-xs text-muted-foreground">{t("categories.builtIn")}</span>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => setDraft(name)}>
                {t("categories.rename")}
              </Button>

              <ConfirmButton
                label={t("common.delete")}
                question={t("categories.deleteConfirm")}
                disabled={remove.isPending}
                onConfirm={() => remove.mutate()}
              />
            </>
          )}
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
            variant="outline"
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
    </li>
  );
}
