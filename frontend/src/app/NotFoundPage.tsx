import { useEffect, useState } from "react";

import { Link, useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button.tsx";
import { cn } from "@/lib/utils.ts";

import { AppLayout } from "./layouts/AppLayout.tsx";
import { useLayout } from "./layouts/use-layout.ts";

/** Signed-in users keep the navigation around the message; visitors see the message alone. */
export function NotFoundPage() {
  const { session } = useRouter().options.context;
  const [signedIn, setSignedIn] = useState<boolean>();

  useEffect(() => {
    session.isAuthenticated().then(setSignedIn, () => setSignedIn(false));
  }, [session]);

  if (signedIn === undefined) return null;

  if (!signedIn) {
    return (
      <main className="flex min-h-svh bg-background px-5 py-8 text-foreground">
        <NotFoundMessage />
      </main>
    );
  }

  return (
    <AppLayout>
      <NotFoundMessage />
    </AppLayout>
  );
}

function NotFoundMessage() {
  const { t } = useTranslation();
  const router = useRouter();
  const mobile = useLayout() === "mobile";

  const goBack = () => {
    // Opened by a direct link there is nothing to go back to inside the app.
    if (router.history.canGoBack()) router.history.back();
    else void router.navigate({ to: "/" });
  };

  return (
    <div className="flex min-h-page w-full items-center justify-center">
      <div className="grid w-full max-w-110 justify-items-center gap-7 text-center">
        <NotFoundArt className={mobile ? "h-31.25 w-75" : "h-37.5 w-90"} />

        <div className="grid gap-2">
          <span className="text-13 font-bold text-muted-soft">{t("routes.notFoundEyebrow")}</span>

          <h1 className={cn("font-extrabold tracking-brand", mobile ? "text-26" : "text-28")}>
            {t("routes.notFoundTitle")}
          </h1>

          <p className="text-14 leading-normal text-balance text-muted-foreground">
            {t("routes.notFoundText")}
          </p>
        </div>

        <div className={cn("flex gap-2.5", mobile ? "w-full flex-col" : "justify-center")}>
          <Button asChild size={mobile ? "lg" : "default"}>
            <Link to="/">{t("routes.notFoundHome")}</Link>
          </Button>

          <Button variant="secondary" size={mobile ? "lg" : "default"} onClick={goBack}>
            {t("routes.notFoundBack")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A trend line that breaks off where the page should be. */
function NotFoundArt({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 360 150"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("max-w-full", className)}
    >
      <path d="M8 142h344M8 98h344M8 54h344M8 10h344" className="stroke-sidebar-border" />
      <path d="M12 118l44-26 40 14 46-44 38 18" className="stroke-accent-icon" strokeWidth={4} />
      <path
        d="M180 80l46-20 40 26 38-42 44-14"
        className="stroke-border-strong"
        strokeWidth={4}
        strokeDasharray="1 11"
      />
      <circle cx="180" cy="80" r="13" className="fill-background" />
      <circle cx="180" cy="80" r="7" className="stroke-accent-icon" strokeWidth={4} />
    </svg>
  );
}
