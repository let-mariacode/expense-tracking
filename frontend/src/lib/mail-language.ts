export type MailLanguage = "uk" | "en";

/** The language the letters are written in: the one of the interface. */
export const mailLanguage = (language: string): MailLanguage =>
  language.startsWith("uk") ? "uk" : "en";
