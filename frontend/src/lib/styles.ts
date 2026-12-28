import { cn } from "@/lib/utils.ts";

export const CARD = "rounded-24 border border-border bg-card";

export const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring";

export const FORM_SELECT = "h-11.5 rounded-12 border-border bg-field px-3.5 text-15 font-semibold";

export const LINK = cn("rounded-4 text-13 font-bold text-accent-text hover:underline", FOCUS);
