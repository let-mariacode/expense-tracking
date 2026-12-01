import { useTranslation } from "react-i18next";
import { Alert, AlertDescription } from "@/components/ui/alert.tsx";
import { Button } from "@/components/ui/button.tsx";
import type { TranslationKey } from "@/i18n/index.ts";

/** A translated error message, with a retry button for failed loads. */
export function ErrorNotice(props: {
  message: TranslationKey;
  detail?: TranslationKey;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();

  return (
    <Alert variant="destructive">
      <AlertDescription className="flex flex-wrap items-center gap-3">
        <span>
          {t(props.message)}
          {props.detail ? ` ${t(props.detail)}` : null}
        </span>

        {props.onRetry ? (
          <Button type="button" variant="outline" size="sm" onClick={props.onRetry}>
            {t("common.retry")}
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
