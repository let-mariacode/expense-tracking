export type MailLanguage = "uk" | "en";

export const mailLanguage = (language: string): MailLanguage =>
  language.startsWith("uk") ? "uk" : "en";
