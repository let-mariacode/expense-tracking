import { useState } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";

import { meQueryKey, meQueryOptions } from "./queries.ts";

/**
 * Asks once, of new and existing accounts alike, whether merchant names may go to the AI model.
 * Closing it without an answer leaves the suggestions off and asks again next time.
 */
export function AiConsentDialog() {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const me = useQuery(meQueryOptions(api));

  const [dismissed, setDismissed] = useState(false);

  const answer = useMutation({
    mutationFn: (value: boolean) => api.updateMe({ ai_suggestions: value }),

    onSuccess: (updated) => {
      queryClient.setQueryData(meQueryKey, updated);
    },
  });

  if (!me.data || me.data.ai_suggestions_answered || dismissed) return null;

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : setDismissed(true))}>
      <DialogContent>
        <DialogTitle className="pr-10">{t("profile.aiSuggestions.consent.title")}</DialogTitle>

        <DialogDescription>{t("profile.aiSuggestions.description")}</DialogDescription>

        <p className="text-13 text-muted-foreground">{t("profile.aiSuggestions.consent.later")}</p>

        {answer.isError ? <ErrorNotice message={errorMessageKey(answer.error)} /> : null}

        <div className="flex flex-wrap justify-end gap-2.5">
          <Button
            type="button"
            variant="secondary"
            disabled={answer.isPending}
            onClick={() => answer.mutate(false)}
          >
            {t("profile.aiSuggestions.consent.decline")}
          </Button>

          <Button type="button" disabled={answer.isPending} onClick={() => answer.mutate(true)}>
            {t("profile.aiSuggestions.consent.accept")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
