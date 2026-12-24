import type { Mail } from "../mail/mailer.js";

export const MAIL_LANGUAGES = ["uk", "en"] as const;

export type MailLanguage = (typeof MAIL_LANGUAGES)[number];

export const RESET_TOKEN_TTL_MINUTES = 30;

const TEXTS: Record<MailLanguage, { subject: string; body(link: string): string }> = {
  uk: {
    subject: "Скидання пароля",
    body: (link) =>
      [
        "Ви (або хтось інший) попросили скинути пароль у застосунку обліку витрат.",
        `Щоб задати новий пароль, відкрийте посилання: ${link}`,
        `Посилання діє ${RESET_TOKEN_TTL_MINUTES} хвилин і лише один раз.`,
        "Якщо ви цього не просили, нічого не робіть: пароль не змінився.",
      ].join("\n\n"),
  },
  en: {
    subject: "Password reset",
    body: (link) =>
      [
        "You, or someone else, asked to reset the password of your expense tracker account.",
        `To set a new password, open this link: ${link}`,
        `The link works for ${RESET_TOKEN_TTL_MINUTES} minutes and only once.`,
        "If you did not ask for it, do nothing: your password has not changed.",
      ].join("\n\n"),
  },
};

export function passwordResetMail(input: {
  to: string;
  language: MailLanguage;
  appBaseUrl: string;
  token: string;
}): Mail {
  // After "#": browsers do not send that part to any server, so it stays out of access logs.
  const link = `${input.appBaseUrl}/reset-password#token=${input.token}`;

  const text = TEXTS[input.language];

  return { to: input.to, subject: text.subject, text: text.body(link) };
}
