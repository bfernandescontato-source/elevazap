import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ reads: [] as any[], writes: [] as any[], failure: null as null | ((ids: string[]) => string | null) }));
vi.mock("../supabase.js", () => ({ supabase: { from(table: string) {
  const filters: Record<string, any> = {};
  let action = "read", payload: any;
  const query: any = {
    select: () => query, eq: (key: string, value: any) => { filters[key] = value; return query; },
    in: (key: string, value: any) => { filters[key] = value; return query; }, maybeSingle: () => query,
    upsert: (value: any) => { action = "write"; payload = value; return query; },
    delete: () => { action = "delete"; return query; },
    then(resolve: any, reject: any) {
      return Promise.resolve().then(() => {
        if (table === "whatsapp_auth_creds") return { data: { creds: null, account_id: "account" }, error: null };
        if (action !== "read") { db.writes.push({ action, payload, ...filters }); return { data: null, error: null }; }
        db.reads.push({ ...filters });
        const error = db.failure?.(filters.key_id);
        return { data: error ? null : [], error: error ? { message: error, code: "TEST_DB_ERROR" } : null };
      }).then(resolve, reject);
    }
  };
  return query;
} } }));
import { useSupabaseAuthState } from "../auth/supabase-auth-state.js";

describe("real WhatsApp auth storage", () => {
  beforeEach(() => { db.reads.length = 0; db.writes.length = 0; db.failure = null; });

  it("groups 10,000 simultaneous cold reads into 200 bounded database requests", async () => {
    const auth = await useSupabaseAuthState("load-test", "account");
    const results = await Promise.all(Array.from({ length: 10_000 }, (_, i) => auth.state.keys.get("session", [String(i)])));
    expect(results.every(value => Object.keys(value).length === 0)).toBe(true);
    expect(db.reads).toHaveLength(200);
    expect(db.reads.every(read => read.key_id.length <= 50)).toBe(true);
  });

  it("does not hide errors in individual fallback requests", async () => {
    db.failure = ids => ids.length > 1 ? "Bad Request" : "Service unavailable";
    const auth = await useSupabaseAuthState("fallback", "account");
    await expect(auth.state.keys.get("session", ["a", "b"])).rejects.toThrow("Service unavailable");
  });

  it("propagates a single-key Bad Request instead of treating it as missing", async () => {
    db.failure = () => "Bad Request";
    const auth = await useSupabaseAuthState("bad-request", "account");
    await expect(auth.state.keys.get("session", ["a"])).rejects.toThrow("Bad Request");
  });

  it("keeps account, session and key type boundaries", async () => {
    const a = await useSupabaseAuthState("one", "account-a");
    const b = await useSupabaseAuthState("two", "account-b");
    await Promise.all([a.state.keys.get("session", ["x"]), a.state.keys.get("pre-key", ["x"]), b.state.keys.get("session", ["x"])]);
    expect(db.reads).toHaveLength(3);
    expect(db.reads).toEqual(expect.arrayContaining([
      expect.objectContaining({ session_name: "one", account_id: "account-a", key_type: "pre-key" }),
      expect.objectContaining({ session_name: "two", account_id: "account-b", key_type: "session" })
    ]));
  });
});
