import { useEffect, useState } from "react";

import { secondsLeft } from "./view.ts";

/** Whole seconds until the given moment, ticking once a second; 0 when it is unknown or past. */
export function useCountdown(until: string | null, limit = 60): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (until === null) return;

    const tick = () => setNow(Date.now());

    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);

    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [until]);

  return until === null ? 0 : Math.min(limit, secondsLeft(new Date(until).getTime(), now));
}
