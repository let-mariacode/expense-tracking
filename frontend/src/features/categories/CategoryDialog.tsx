import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { categoryKindSchema, type Category, type CategoryKind } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { categoriesQueryKey } from "./queries.ts";

const SELECT = "h-11.5 rounded-12 border-border bg-field px-3.5 text-15 font-semibold";

/** The new-category form: a Dialog, or a Sheet on mobile. */
export function CategoryDialog(props: {
  open: boolean;
  onOpenChange(open: boolean): void;
  asSheet: boolean;
  onCreated?(category: Category): void;
}) {
  const { t } = useTranslation();
  const title = t("categories.dialog.title");

  const form = (
    <NewCategoryForm
      onDone={() => props.onOpenChange(false)}
      {...(props.onCreated ? { onCreated: props.onCreated } : {})}
    />
  );

  if (props.asSheet) {
    return (
      <Sheet open={props.open} onOpenChange={props.onOpenChange}>
        <SheetContent>
          <SheetTitle className="text-20">{title}</SheetTitle>

          <SheetDescription className="sr-only">{title}</SheetDescription>

          {props.open ? form : null}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-w-130 gap-5" closeClassName="top-4 right-4 size-11 rounded-12">
        <DialogTitle className="pr-12 text-22 font-extrabold">{title}</DialogTitle>

        <DialogDescription className="sr-only">{title}</DialogDescription>

        {props.open ? form : null}
      </DialogContent>
    </Dialog>
  );
}

function NewCategoryForm(props: { onDone(): void; onCreated?(category: Category): void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const [name, setName] = useState("");
  const [kind, setKind] = useState<CategoryKind>("expense");

  const create = useMutation({
    mutationFn: () => api.createCategory({ name: name.trim(), kind }),

    onSuccess: async (category) => {
      await queryClient.invalidateQueries({ queryKey: categoriesQueryKey });

      props.onCreated?.(category);
      props.onDone();
    },
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (name.trim()) create.mutate();
  }

  return (
    <form className="grid gap-4" onSubmit={onSubmit}>
      <Field id="category-name" label={t("categories.name")}>
        <Input
          id="category-name"
          className="h-11.5"
          value={name}
          maxLength={50}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>

      <Field id="category-kind" label={t("categories.kind")}>
        <NativeSelect
          id="category-kind"
          className="w-full"
          fieldClassName={SELECT}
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

      {create.isError ? <ErrorNotice message={errorMessageKey(create.error)} /> : null}

      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={!name.trim() || create.isPending}
      >
        {t("common.add")}
      </Button>
    </form>
  );
}
