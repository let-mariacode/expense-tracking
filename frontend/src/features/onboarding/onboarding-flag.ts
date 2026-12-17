const PREFIX = "expense-tracking.onboarding";

export function isOnboardingDone(userId: string): boolean {
  try {
    return localStorage.getItem(`${PREFIX}.done.${userId}`) === "1";
  } catch {
    return false;
  }
}

export const ONBOARDING_METHODS = ["monobank", "imports", "manual"] as const;

export type OnboardingMethod = (typeof ONBOARDING_METHODS)[number];

export function finishOnboarding(userId: string, methods: readonly OnboardingMethod[]): void {
  try {
    localStorage.setItem(`${PREFIX}.done.${userId}`, "1");
    localStorage.setItem(`${PREFIX}.methods.${userId}`, methods.join(","));
  } catch {}
}
