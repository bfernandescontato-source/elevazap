import { afterEach, describe, expect, it, vi } from "vitest";
import { dbResult } from "../utils/db.js";
import { env } from "../env.js";

describe("database deadlines", () => {
  afterEach(() => vi.useRealTimers());

  it("aborts the request when its database deadline expires", async () => {
    vi.useFakeTimers();
    let captured!: AbortSignal;
    const pending = new Promise<any>(() => {});
    const query = Object.assign(pending, { abortSignal(signal: AbortSignal) { captured = signal; return pending; } });
    const result = dbResult("test.database", query);
    const assertion = expect(result).rejects.toMatchObject({ code: "OPERATION_TIMEOUT" });
    expect(captured.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(env.DB_TIMEOUT_MS);
    await assertion;
    expect(captured.aborted).toBe(true);
  });

  it("preserves a database error and its code instead of returning missing data", async () => {
    await expect(dbResult("queue.account-status", Promise.resolve({ data: null, error: { message: "unavailable", code: "57014" } })))
      .rejects.toMatchObject({ message: "queue.account-status: unavailable", code: "57014" });
  });
});
