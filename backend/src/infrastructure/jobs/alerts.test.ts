import { describe, expect, it, vi } from "vitest";

import { createWebhookAlertSink, toJobAlert } from "./alerts.js";

const alert = toJobAlert({
  queue: "maintenance",
  job: "auth.refresh-token-cleanup",
  jobId: "42",
  attemptsMade: 5,
  maxAttempts: 5,
  permanent: false,
  error: new Error("connection refused\nparams: alice@example.com,hash-value"),
  at: new Date("2026-12-11T10:00:00Z"),
});

describe("toJobAlert", () => {
  it("holds the facts of the failure and no query parameters", () => {
    expect(alert).toMatchObject({
      queue: "maintenance",
      job: "auth.refresh-token-cleanup",
      jobId: "42",
      attemptsMade: 5,
      at: "2026-12-11T10:00:00.000Z",
    });

    expect(JSON.stringify(alert)).not.toContain("alice@example.com");
  });
});

type WarnFn = (fields: object, message?: string) => void;

const logger = () => ({ warn: vi.fn<WarnFn>() });

describe("createWebhookAlertSink", () => {
  it("posts the alert as JSON with a readable text", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));

    await createWebhookAlertSink("https://alerts.example/hook", logger(), fetchImpl)(alert);

    expect(fetchImpl).toHaveBeenCalledOnce();

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];

    const body = JSON.parse(String(init.body)) as { text: string; queue: string };

    expect(url).toBe("https://alerts.example/hook");
    expect(init.method).toBe("POST");
    expect(body.queue).toBe("maintenance");
    expect(body.text).toContain("maintenance/auth.refresh-token-cleanup");
  });

  it("logs a warning, and does not throw or print the URL, when delivery fails", async () => {
    const log = logger();

    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error("network down");
    });

    await expect(
      createWebhookAlertSink("https://alerts.example/hook?key=secret-key", log, fetchImpl)(alert),
    ).resolves.toBeUndefined();

    expect(log.warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain("secret-key");
  });

  it("logs a warning when the service answers with an error status", async () => {
    const log = logger();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 500 }));

    await createWebhookAlertSink("https://alerts.example/hook", log, fetchImpl)(alert);

    expect(log.warn).toHaveBeenCalledWith({ status: 500 }, expect.any(String));
  });
});
