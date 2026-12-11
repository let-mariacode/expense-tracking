import { describe, expect, it } from "vitest";
import { safeErrorText, serializeError } from "./errors.js";

/** The shape of a Drizzle query failure: the SQL and its parameters are in the message. */
function queryFailure() {
  const cause = Object.assign(new Error("duplicate key value violates unique constraint"), {
    code: "23505",
    constraint: "users_email_unique",
    detail: "Key (email)=(alice@example.com) already exists.",
  });

  const error = new Error(
    'Failed query: insert into "users" ("email", "password_hash") values ($1, $2)\nparams: alice@example.com,$argon2id$v=19$secret-hash',
    { cause },
  );

  error.name = "DrizzleQueryError";

  return Object.assign(error, { params: ["alice@example.com", "$argon2id$secret-hash"] });
}

describe("serializeError", () => {
  it("cuts query parameters out of the message and the stack", () => {
    const safe = serializeError(queryFailure());

    expect(safe.message).toContain("Failed query");
    expect(JSON.stringify(safe)).not.toContain("secret-hash");
    expect(JSON.stringify(safe)).not.toContain("alice@example.com");
  });

  it("keeps what is needed to diagnose: type, code, constraint and the cause chain", () => {
    const safe = serializeError(queryFailure());

    expect(safe.type).toBe("DrizzleQueryError");
    expect(safe.cause).toMatchObject({ code: "23505", constraint: "users_email_unique" });
  });

  it("handles values that are not errors", () => {
    expect(serializeError("plain text")).toEqual({ type: "NonError", message: "plain text" });
  });

  it("stops following causes that loop", () => {
    const a = new Error("a");
    const b = new Error("b", { cause: a });

    (a as { cause?: unknown }).cause = b;

    expect(() => serializeError(a)).not.toThrow();
  });
});

describe("safeErrorText", () => {
  it("shortens long text", () => {
    expect(safeErrorText("x".repeat(600)).length).toBe(501);
  });
});
