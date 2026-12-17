import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend, testUser } from "../test/fake-backend.ts";

import { ApiError, createApiClient } from "./client.ts";

describe("api client", () => {
  let backend: ReturnType<typeof fakeBackend>;

  beforeEach(() => {
    backend = fakeBackend();
    localStorage.clear();
    sessionStorage.clear();
  });

  const client = () => createApiClient({ fetch: backend.fetch, locks: null });

  async function signedIn() {
    const api = client();

    await api.login({ email: testUser.email, password: "correct horse" });

    return api;
  }

  it("keeps the access token in memory only", async () => {
    const api = client();

    await api.login({ email: testUser.email, password: "correct horse" });

    expect(api.isAuthenticated()).toBe(true);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");

    await api.getMe();

    expect(backend.lastRequest("GET", "/api/v1/users/me")?.headers.authorization).toBe(
      `Bearer ${backend.validToken}`,
    );
  });

  it("refreshes with no body and no JSON content type", async () => {
    backend.hasRefreshCookie = true;

    expect(await client().refresh()).toBe(true);

    const refresh = backend.lastRequest("POST", "/api/v1/auth/refresh");

    expect(refresh?.body).toBeUndefined();
    expect(refresh?.headers["content-type"]).toBeUndefined();
    expect(refresh?.credentials).toBe("same-origin");
  });

  it("reports no session when the refresh cookie is missing or the server is down", async () => {
    expect(await client().refresh()).toBe(false);

    backend.down = true;

    expect(await client().refresh()).toBe(false);
  });

  it("refreshes once on 401 and retries the request", async () => {
    const api = client();

    await api.login({ email: testUser.email, password: "correct horse" });
    backend.expireAccessToken();

    const user = await api.getMe();

    expect(user.email).toBe(testUser.email);
    expect(backend.count("POST", "/api/v1/auth/refresh")).toBe(1);
    expect(backend.count("GET", "/api/v1/users/me")).toBe(2);
  });

  it("shares one refresh between concurrent requests that hit 401", async () => {
    const api = client();

    await api.login({ email: testUser.email, password: "correct horse" });
    backend.expireAccessToken();

    await Promise.all([api.getMe(), api.getMe(), api.getMe()]);

    expect(backend.count("POST", "/api/v1/auth/refresh")).toBe(1);
  });

  it("serializes refreshes across tabs with a lock", async () => {
    const lockNames: string[] = [];

    const locks = {
      request<T>(name: string, callback: () => Promise<T>): Promise<T> {
        lockNames.push(name);

        return callback();
      },
    };

    backend.hasRefreshCookie = true;

    const api = createApiClient({ fetch: backend.fetch, locks });

    expect(await api.refresh()).toBe(true);
    expect(lockNames).toEqual(["expense-tracking:auth-refresh"]);
  });

  it("ends the session when the refresh fails", async () => {
    const api = client();
    const ended = vi.fn<() => void>();

    api.onSessionEnded(ended);

    await api.login({ email: testUser.email, password: "correct horse" });
    backend.expireAccessToken();
    backend.hasRefreshCookie = false;

    await expect(api.getMe()).rejects.toMatchObject({ status: 401 });
    expect(api.isAuthenticated()).toBe(false);
    expect(ended).toHaveBeenCalledOnce();
  });

  it("keeps the session when the refresh call is rate limited", async () => {
    const limited: typeof backend.fetch = async (input, init) =>
      String(input).includes("/auth/refresh")
        ? new Response(JSON.stringify({ error: { code: "rate_limited", message: "slow" } }), {
            status: 429,
            headers: { "content-type": "application/json" },
          })
        : backend.fetch(input, init);

    const api = createApiClient({ fetch: limited, locks: null });
    const ended = vi.fn<() => void>();

    api.onSessionEnded(ended);

    await api.login({ email: testUser.email, password: "correct horse" });
    backend.expireAccessToken();

    await expect(api.getMe()).rejects.toMatchObject({ status: 429 });
    expect(ended).not.toHaveBeenCalled();
    expect(api.isAuthenticated()).toBe(true);
  });

  it("drops the token on logout even when the server cannot be reached", async () => {
    const api = client();

    await api.login({ email: testUser.email, password: "correct horse" });
    backend.down = true;

    await api.logout();

    expect(api.isAuthenticated()).toBe(false);
  });

  it("sends logout with no body", async () => {
    const api = client();

    await api.login({ email: testUser.email, password: "correct horse" });
    await api.logout();

    const logout = backend.lastRequest("POST", "/api/v1/auth/logout");

    expect(logout?.body).toBeUndefined();
    expect(logout?.headers["content-type"]).toBeUndefined();
  });

  it("maps backend errors to ApiError with code and details", async () => {
    const api = client();

    const error = await api
      .register({ email: "bad", password: "x", base_currency: "UAH" })
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 400, code: "validation_error" });
    expect((error as ApiError).details[0]?.path).toBe("body.email");
  });

  it("rejects responses that do not match the schema", async () => {
    const api = client();

    await api.login({ email: testUser.email, password: "correct horse" });
    backend.malformedMe = true;

    await expect(api.getMe()).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("reports network failures as network_error", async () => {
    backend.down = true;

    await expect(client().getCurrencies()).rejects.toMatchObject({
      status: 0,
      code: "network_error",
    });
  });

  describe("account", () => {
    it("changes the password and keeps the new access token, so the session goes on", async () => {
      const api = await signedIn();

      const before = backend.validToken;

      await api.changePassword({
        current_password: "correct horse",
        new_password: "another horse staple",
      });

      expect(backend.validToken).not.toBe(before);
      expect(api.isAuthenticated()).toBe(true);
      expect((await api.getMe()).email).toBe(testUser.email);
      expect(backend.requests.filter((r) => r.path === "/api/v1/auth/refresh")).toHaveLength(0);
    });

    it("reports a wrong current password as invalid_password", async () => {
      const api = await signedIn();

      await expect(
        api.changePassword({ current_password: "wrong", new_password: "another horse staple" }),
      ).rejects.toMatchObject({ status: 403, code: "invalid_password" });
    });

    it("signs out everywhere without a body and forgets the token", async () => {
      const api = await signedIn();

      await api.logoutEverywhere();

      const request = backend.lastRequest("POST", "/api/v1/auth/logout-all");

      expect(request?.body).toBeUndefined();
      expect(request?.headers["content-type"]).toBeUndefined();
      expect(api.isAuthenticated()).toBe(false);
    });

    it("deletes the account with the password in the body and forgets the token", async () => {
      const api = await signedIn();

      await api.deleteAccount({ current_password: "correct horse" });

      expect(backend.lastRequest("DELETE", "/api/v1/users/me")?.body).toBe(
        JSON.stringify({ current_password: "correct horse" }),
      );

      expect(api.isAuthenticated()).toBe(false);
    });

    it("exports and changes the e-mail and name", async () => {
      const api = await signedIn();

      expect(await api.exportData()).toMatchObject({ format_version: 1 });

      expect(
        (await api.changeEmail({ email: "x@example.com", current_password: "correct horse" }))
          .email,
      ).toBe("x@example.com");

      expect((await api.updateMe({ name: "Nick" })).name).toBe("Nick");
    });
  });
});
