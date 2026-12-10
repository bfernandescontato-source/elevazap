import { describe, expect, it, vi } from "vitest";
import { orderedKeyStore } from "../auth/ordered-key-store.js";

function ordered() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const result = tail.catch(() => undefined).then(work);
    tail = result;
    return result;
  };
}

describe("auth ordering barriers", () => {
  it("keeps reads before and after a pending write in different snapshots", async () => {
    let value = "old";
    const store = orderedKeyStore({ get: async () => ({ x: value }), set: async () => { value = "new"; } }, ordered());
    const before = store.get("session", ["x"]);
    const write = store.set({});
    const after = store.get("session", ["x"]);
    expect(await before).toEqual({ x: "old" });
    await write;
    expect(await after).toEqual({ x: "new" });
  });

  it("orders clear between reads and recovers the queue after a failed write", async () => {
    let values = { x: "old" } as Record<string, string>;
    const store = orderedKeyStore({ get: async () => ({ ...values }), set: async () => { throw new Error("write failed"); }, clear: async () => { values = {}; } }, ordered());
    const before = store.get("session", ["x"]);
    const clear = store.clear();
    const after = store.get("session", ["x"]);
    expect(await before).toEqual({ x: "old" });
    await clear;
    expect(await after).toEqual({});
    await expect(store.set({})).rejects.toThrow("write failed");
    expect(await store.get("session", ["x"])).toEqual({});
  });

  it("deduplicates keys but returns only each caller's requested keys", async () => {
    const get = vi.fn(async () => ({ a: 1, b: 2 }));
    const store = orderedKeyStore({ get, set: async () => {} }, ordered());
    const results = await Promise.all([store.get("session", ["a"]), store.get("session", ["a", "b"])]);
    expect(get).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledWith("session", ["a", "b"]);
    expect(results).toEqual([{ a: 1 }, { a: 1, b: 2 }]);
  });
});
