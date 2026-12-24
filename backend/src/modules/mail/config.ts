import type { MailConfig } from "../../app/config/env.js";

import { createFakeMailer, createResendMailer, type Mailer } from "./mailer.js";

export interface MailSetup {
  mailer: Mailer;
  /** Where the web app is, for the links in the letters. */
  appBaseUrl: string;
}

/** Undefined when the application cannot send mail; nothing then promises a letter. */
export function createMailSetup(config: MailConfig): MailSetup | undefined {
  if (config.mode === "disabled") return undefined;

  if (config.mode === "fake") {
    return { mailer: createFakeMailer(), appBaseUrl: config.appBaseUrl };
  }

  if (!config.apiKey) return undefined;

  return {
    mailer: createResendMailer({ apiKey: config.apiKey, from: config.from }),
    appBaseUrl: config.appBaseUrl,
  };
}
