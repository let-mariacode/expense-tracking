/** Puts a mail job on the queue. Given only when the application can send mail. */
export type EnqueueMail = (job: string, data: object) => Promise<void>;
