import type { Mail } from "../mail/mailer.js";

import { CODE_TTL_MINUTES } from "./email-codes.js";
import type { CodePurpose } from "./email-codes.repository.js";

export const MAIL_LANGUAGES = ["uk", "en"] as const;

export type MailLanguage = (typeof MAIL_LANGUAGES)[number];

interface Text {
  subject: string;
  body(value: string): string;
}

const CODE: Record<MailLanguage, Record<CodePurpose, Text>> = {
  uk: {
    register: {
      subject: "Код реєстрації",
      body: (code) =>
        [
          `Ваш код реєстрації в застосунку обліку витрат: ${code}`,
          `Код діє ${CODE_TTL_MINUTES} хвилин.`,
          "Якщо ви не реєструвалися, нічого не робіть: обліковий запис не створено.",
        ].join("\n\n"),
    },
    reset: {
      subject: "Код для скидання пароля",
      body: (code) =>
        [
          `Ваш код для нового пароля: ${code}`,
          `Код діє ${CODE_TTL_MINUTES} хвилин. Нікому його не повідомляйте.`,
          "Якщо ви цього не просили, нічого не робіть: пароль не змінився.",
        ].join("\n\n"),
    },
    verify: {
      subject: "Код підтвердження пошти",
      body: (code) =>
        [
          `Ваш код підтвердження пошти: ${code}`,
          `Код діє ${CODE_TTL_MINUTES} хвилин.`,
          "Якщо ви цього не чекали, нічого не робіть.",
        ].join("\n\n"),
    },
  },
  en: {
    register: {
      subject: "Your registration code",
      body: (code) =>
        [
          `Your expense tracker registration code: ${code}`,
          `The code works for ${CODE_TTL_MINUTES} minutes.`,
          "If you did not register, do nothing: no account has been created.",
        ].join("\n\n"),
    },
    reset: {
      subject: "Your password reset code",
      body: (code) =>
        [
          `Your code for a new password: ${code}`,
          `The code works for ${CODE_TTL_MINUTES} minutes. Do not tell it to anyone.`,
          "If you did not ask for it, do nothing: your password has not changed.",
        ].join("\n\n"),
    },
    verify: {
      subject: "Your email confirmation code",
      body: (code) =>
        [
          `Your email confirmation code: ${code}`,
          `The code works for ${CODE_TTL_MINUTES} minutes.`,
          "If you did not expect this, do nothing.",
        ].join("\n\n"),
    },
  },
};

const ALREADY_REGISTERED: Record<MailLanguage, { subject: string; text: string }> = {
  uk: {
    subject: "У вас уже є обліковий запис",
    text: [
      "Хтось указав цю адресу в застосунку обліку витрат, але вона вже належить обліковому запису.",
      "Якщо це були ви, увійдіть із нею. Забули пароль? Натисніть «Забули пароль?» на сторінці входу.",
      "Якщо це були не ви, нічого не робіть: в обліковому записі нічого не змінилося.",
    ].join("\n\n"),
  },
  en: {
    subject: "You already have an account",
    text: [
      "Someone gave this address to the expense tracker, but it already belongs to an account.",
      'If it was you, log in with it. Forgot the password? Press "Forgot password?" on the login page.',
      "If it was not you, do nothing: nothing in the account has changed.",
    ].join("\n\n"),
  },
};

const CHANGED: Record<MailLanguage, Text> = {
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

export function codeMail(input: {
  to: string;
  language: MailLanguage;
  purpose: CodePurpose;
  code: string;
}): Mail {
  const text = CODE[input.language][input.purpose];

  return { to: input.to, subject: text.subject, text: text.body(input.code) };
}

export function alreadyRegisteredMail(input: { to: string; language: MailLanguage }): Mail {
  return { to: input.to, ...ALREADY_REGISTERED[input.language] };
}

export function emailChangedMail(input: {
  to: string;
  newEmail: string;
  language: MailLanguage;
}): Mail {
  const text = CHANGED[input.language];

  return { to: input.to, subject: text.subject, text: text.body(input.newEmail) };
}
