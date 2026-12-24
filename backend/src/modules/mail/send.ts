import { PermanentJobError } from "../../infrastructure/jobs/jobs.js";

import { MailError, type Mail, type Mailer } from "./mailer.js";

/** Sends from a background job: a letter that can never go fails the job at once. */
export async function sendMail(mailer: Mailer, mail: Mail): Promise<void> {
  try {
    await mailer.send(mail);
  } catch (err) {
    if (err instanceof MailError && err.permanent) throw new PermanentJobError(err.message);

    throw err;
  }
}
