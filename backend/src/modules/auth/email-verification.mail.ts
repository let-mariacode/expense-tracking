import type { Mail } from "../mail/mailer.js";

import type { MailLanguage } from "./password-reset.mail.js";

export const VERIFICATION_TOKEN_TTL_HOURS = 24;

const CONFIRM: Record<MailLanguage, { subject: string; body(link: string): string }> = {
  uk: {
    subject: "Підтвердження пошти",
    body: (link) =>
      [
        "Цю адресу вказано в обліковому записі застосунку обліку витрат.",
        `Щоб підтвердити її, відкрийте посилання: ${link}`,
        `Посилання діє ${VERIFICATION_TOKEN_TTL_HOURS} години.`,
        "Якщо ви цього не чекали, нічого не робіть.",
      ].join("\n\n"),
  },
  en: {
    subject: "Confirm your email",
    body: (link) =>
      [
        "This address was given for an expense tracker account.",
        `To confirm it, open this link: ${link}`,
        `The link works for ${VERIFICATION_TOKEN_TTL_HOURS} hours.`,
        "If you did not expect this, do nothing.",
      ].join("\n\n"),
  },
};

const CHANGED: Record<MailLanguage, { subject: string; body(email: string): string }> = {
  uk: {
    subject: "Пошту облікового запису змінено",
    body: (email) =>
      [
        `Пошту для входу в застосунок обліку витрат змінено на ${email}.`,
        "Якщо це були не ви, зверніться до того, хто обслуговує застосунок.",
      ].join("\n\n"),
  },
  en: {
    subject: "The email of your account was changed",
    body: (email) =>
      [
        `The email used to log in to your expense tracker account is now ${email}.`,
        "If this was not you, contact the person who runs the application.",
      ].join("\n\n"),
  },
};

export function verificationMail(input: {
  to: string;
  language: MailLanguage;
  appBaseUrl: string;
  token: string;
}): Mail {
  const link = `${input.appBaseUrl}/verify-email#token=${input.token}`;

  const text = CONFIRM[input.language];

  return { to: input.to, subject: text.subject, text: text.body(link) };
}

export function emailChangedMail(input: {
  to: string;
  newEmail: string;
  language: MailLanguage;
}): Mail {
  const text = CHANGED[input.language];

  return { to: input.to, subject: text.subject, text: text.body(input.newEmail) };
}
