import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";

/** A destructive action that asks once, in place, before it runs. */
export function ConfirmButton(props: {
  label: string;
  question: string;
  disabled?: boolean;
  /** The confirming button; "Delete" when left out. */
  confirmLabel?: string;
  onConfirm(): void;
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={props.disabled}
        onClick={() => setAsking(true)}
      >
        {props.label}
      </Button>
    );
  }

  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      {props.question}

      <Button
        type="button"
        variant="destructive"
        size="sm"
        disabled={props.disabled}
        onClick={() => {
          setAsking(false);
          props.onConfirm();
        }}
      >
        {props.confirmLabel ?? t("common.delete")}
      </Button>

      <Button type="button" variant="outline" size="sm" onClick={() => setAsking(false)}>
        {t("common.cancel")}
      </Button>
    </span>
  );
}
