import { useEffect, useState } from "react";

import { useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { ApiError } from "@/api/client.ts";
import { Button } from "@/components/ui/button.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";

const DEFAULT_WAIT_SECONDS = 10;

export function isUnreachable(error: unknown): error is ApiError {
  return (
    error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500)
  );
}

export function ConnectionLost({ error }: { error: ApiError }) {
  const { t } = useTranslation();
  const router = useRouter();

  const wait = error.retryAfterSeconds ?? DEFAULT_WAIT_SECONDS;

  const [counted, setCounted] = useState({ error, left: wait });

  const left = counted.error === error ? counted.left : wait;

  useEffect(() => {
    let seconds = error.retryAfterSeconds ?? DEFAULT_WAIT_SECONDS;

    const timer = setInterval(() => {
      seconds -= 1;

      setCounted({ error, left: Math.max(0, seconds) });

      if (seconds <= 0) {
        clearInterval(timer);
        void router.invalidate();
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [error, router]);

  return (
    <main className="mx-auto grid w-full max-w-md content-start px-5 py-8">
      <ErrorCard
        title={t("routes.offlineTitle")}
        actions={
          <Button disabled={error.status === 429} onClick={() => void router.invalidate()}>
            {t("routes.offlineRetry")}
          </Button>
        }
      >
        {t("routes.offlineText", { seconds: left })}
      </ErrorCard>
    </main>
  );
}
