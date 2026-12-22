import { useEffect } from "react";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { Transaction } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { cn } from "@/lib/utils.ts";

import { invalidateMoney } from "./queries.ts";

const VISIBLE_MS = 10_000;

/** Offers to take back a deletion for a little while after it. */
export function UndoDelete(props: { transaction: Transaction; mobile: boolean; onClose(): void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const { transaction, onClose } = props;

  const restore = useMutation({
    mutationFn: () => api.restoreTransaction(transaction.id),

    onSuccess: async () => {
      await invalidateMoney(queryClient);

      onClose();
    },
  });

  // A failed restore stays on screen until it is retried or dismissed.
  const waiting = restore.isIdle;

  useEffect(() => {
    if (!waiting) return;

    const timer = setTimeout(onClose, VISIBLE_MS);

    return () => clearTimeout(timer);
  }, [waiting, onClose]);

  return (
    <output
      aria-live="polite"
      className={cn(
        "fixed z-50 grid gap-2 rounded-20 border border-border-strong bg-card p-4 text-card-foreground shadow-panel animate-in fade-in-0 slide-in-from-bottom-2",
        props.mobile ? "inset-x-4 bottom-24" : "bottom-6 left-1/2 w-85 -translate-x-1/2",
      )}
    >
      <div className="flex items-center gap-2.5">
        <span className="min-w-0 flex-1 text-14 font-extrabold">{t("transactions.deleted")}</span>

        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={restore.isPending}
          onClick={() => restore.mutate()}
        >
          {t("transactions.undo")}
        </Button>

        <button
          type="button"
          aria-label={t("ui.close")}
          onClick={onClose}
          className="flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-hidden hover:bg-selected focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>

      {restore.isError ? <ErrorNotice message={errorMessageKey(restore.error)} /> : null}
    </output>
  );
}
