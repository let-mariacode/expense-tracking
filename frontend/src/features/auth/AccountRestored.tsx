import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button.tsx";

import { accountRestoredKey } from "./queries.ts";

/** Says once that logging in took back the deletion of the account. */
export function AccountRestored() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const restored = useQuery({
    queryKey: accountRestoredKey,
    queryFn: () => false,
    staleTime: Infinity,
    gcTime: Infinity,
  });

  if (!restored.data) return null;

  return (
    <aside className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-14 border border-accent-from/35 bg-accent-from/10 px-3.5 py-3 text-13 text-chip-foreground">
      <output>{t("auth.restored.text")}</output>

      <Button
        variant="secondary"
        onClick={() => queryClient.setQueryData(accountRestoredKey, false)}
      >
        {t("auth.restored.close")}
      </Button>
    </aside>
  );
}
