import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import { ErrorBlock } from "@/components/ui/error-state.tsx";
import type { TranslationKey } from "@/i18n/index.ts";

/** A translated error message in the shared error block, with a retry button for failed loads. */
export function ErrorNotice(props: {
  message: TranslationKey;
  detail?: TranslationKey;
  title?: TranslationKey;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();

  return (
    <ErrorBlock
      {...(props.title ? { title: t(props.title) } : {})}
      {...(props.onRetry
        ? {
            actions: (
              <Button type="button" variant="secondary" size="sm" onClick={props.onRetry}>
                {t("common.retry")}
              </Button>
            ),
          }
        : {})}
    >
      {t(props.message)}
      {props.detail ? ` ${t(props.detail)}` : null}
    </ErrorBlock>
  );
}
