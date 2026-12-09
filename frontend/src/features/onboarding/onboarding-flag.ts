const PREFIX = "expense-tracking.onboarding";

/**
 * "Onboarding finished" is a harmless per-user preference kept in localStorage
 * (one flag per user id, so a second account on the same browser still sees
 * the welcome flow). Storage failures count as "not done".
 */
export function isOnboardingDone(userId: string): boolean {
  try {
    return localStorage.getItem(`${PREFIX}.done.${userId}`) === "1";
  } catch {
    return false;
  }
}

export const ONBOARDING_METHODS = ["monobank", "imports", "manual"] as const;

export type OnboardingMethod = (typeof ONBOARDING_METHODS)[number];

/** Marks the flow finished; the chosen ways of adding transactions are only remembered (mock). */
export function finishOnboarding(userId: string, methods: readonly OnboardingMethod[]): void {
  try {
    localStorage.setItem(`${PREFIX}.done.${userId}`, "1");
    localStorage.setItem(`${PREFIX}.methods.${userId}`, methods.join(","));
  } catch {
    // Private mode: the flow shows again next time.
  }
}
