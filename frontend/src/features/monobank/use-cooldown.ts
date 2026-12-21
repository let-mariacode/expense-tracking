import { useEffect, useState } from "react";

import { secondsLeft, SYNC_COOLDOWN_SECONDS } from "./view.ts";

/** Seconds left before another manual sync may be asked for, and the way to start the wait. */
export function useCooldown(): [number, () => void] {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (until <= Date.now()) return;

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [until]);

  return [
    secondsLeft(until, now),
    () => {
      const start = Date.now();

      setNow(start);
      setUntil(start + SYNC_COOLDOWN_SECONDS * 1000);
    },
  ];
}
