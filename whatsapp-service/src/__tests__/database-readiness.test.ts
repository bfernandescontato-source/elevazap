import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ error: null as null | { message: string }, calls: 0 }));
vi.mock("../supabase.js", () => ({ supabase: { from: () => ({ select: () => ({ limit: async () => {
  db.calls++;
  return { data: db.error ? null : [], error: db.error };
} }) }) } }));
vi.mock("../senders/runtime.js", () => ({ getSenderRuntimeStats: () => ({ connected: 1 }) }));
vi.mock("../offers/offer-retry.js", () => ({ retryCapturedOffer: vi.fn() }));
import { createHttpServer, type ServiceReadiness } from "../routes/http.js";

describe("database readiness", () => {
  beforeEach(() => { db.error = null; db.calls = 0; });
  function setup(queue = true) {
    const readiness: ServiceReadiness = { processStarted: true, supabase: true, queue, lastError: null };
    const app = createHttpServer({ current: null }, readiness);
    const handler = (app as any)._router.stack.find((layer: any) => layer.route?.path === "/ready").route.stack[0].handle;
    async function request() {
      const response: any = { code: 0, body: null, status(code: number) { this.code = code; return this; }, json(body: any) { this.body = body; } };
      await handler({}, response);
      return response;
    }
    return { readiness, request };
  }

  it("reports a database outage after startup and detects recovery", async () => {
    const { readiness, request } = setup();
    expect((await request()).code).toBe(200);
    db.error = { message: "database offline" };
    const failed = await request();
    expect(failed.code).toBe(503);
    expect(failed.body.supabase_accessible).toBe(false);
    db.error = null;
    const recovered = await request();
    expect(recovered.code).toBe(200);
    expect(readiness.lastError).toBeNull();
    expect(db.calls).toBe(3);
  });

  it("does not declare the service ready while initialization is incomplete", async () => {
    const { request } = setup(false);
    expect((await request()).code).toBe(503);
    expect(db.calls).toBe(0);
  });
});
