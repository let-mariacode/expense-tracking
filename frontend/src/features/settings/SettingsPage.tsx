import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { useLayout } from "@/app/layouts/use-layout.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { monobankQueryOptions } from "@/features/monobank/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { cn } from "@/lib/utils.ts";

import { AppearanceSection } from "./AppearanceSection.tsx";
import { DataSection } from "./DataSection.tsx";
import { MobileSections } from "./MobileSections.tsx";
import { ProfileSection } from "./ProfileSection.tsx";
import { SessionSection } from "./SessionSection.tsx";

export function SettingsPage() {
  const { t } = useTranslation();

  const mobile = useLayout() === "mobile";

  const api = useApi();

  const me = useQuery(meQueryOptions(api));

  const monobank = useQuery(monobankQueryOptions(api)).data?.available !== false;

  return (
    <div className={cn("grid grid-cols-1 gap-5", mobile ? "gap-3.5 pb-25" : "max-w-225")}>
      <header className={cn("grid gap-1", mobile && "px-1")}>
        <h1 className={cn("font-extrabold tracking-brand", mobile ? "text-26" : "text-28")}>
          {t("settings.title")}
        </h1>

        {mobile ? null : <p className="text-14 text-muted-foreground">{t("settings.subtitle")}</p>}
      </header>

      {mobile ? <MobileSections monobank={monobank} /> : null}

      {me.isPending ? <SettingsSkeleton /> : null}

      {me.isError ? (
        <>
          <ErrorNotice
            message="profile.loadError"
            detail={errorMessageKey(me.error)}
            onRetry={() => void me.refetch()}
          />

          <AppearanceSection />

          <SessionSection user={undefined} />
        </>
      ) : null}

      {me.data ? (
        <>
          <ProfileSection user={me.data} />

          <AppearanceSection />

          <SessionSection user={me.data} />

          <DataSection />
        </>
      ) : null}
    </div>
  );
}

function SettingsSkeleton() {
  const { t } = useTranslation();

  return (
    <div className="grid gap-5" aria-busy="true">
      <output className="sr-only">{t("profile.loading")}</output>

      {[0, 1, 2].map((index) => (
        <Skeleton key={index} className="h-44 rounded-24" />
      ))}
    </div>
  );
}
