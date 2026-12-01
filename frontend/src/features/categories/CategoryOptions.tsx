import { useTranslation } from "react-i18next";
import type { Category, CategoryKind } from "@/api/schemas.ts";
import { NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { categoryName } from "./category-names.ts";

/**
 * Both groups are always offered (a refund is income in an expense category);
 * `first` only decides which group comes first.
 */
export function CategoryOptions({
  categories,
  first = "expense",
}: {
  categories: readonly Category[];
  first?: CategoryKind;
}) {
  const { t } = useTranslation();
  const kinds: CategoryKind[] = first === "expense" ? ["expense", "income"] : ["income", "expense"];

  return kinds.map((kind) => (
    <NativeSelectOptGroup key={kind} label={t(`categories.groups.${kind}`)}>
      {categories
        .filter((category) => category.kind === kind)
        .map((category) => (
          <NativeSelectOption key={category.id} value={category.id}>
            {categoryName(category, t)}
          </NativeSelectOption>
        ))}
    </NativeSelectOptGroup>
  ));
}
