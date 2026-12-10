import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ updates: [] as Record<string, unknown>[], rpc: vi.fn() }));
vi.mock("../supabase.js", () => ({ supabase: {
  rpc: db.rpc,
  from: () => ({ update: (values: Record<string, unknown>) => {
    db.updates.push(values);
    const query: any = { eq: () => query, then: (resolve: any) => Promise.resolve({ data: [], error: null }).then(resolve) };
    return query;
  } })
} }));
vi.mock("../senders/runtime.js", () => ({ getSenderSock: vi.fn(), getSenderSockById: vi.fn() }));
import { GlobalSendQueue } from "../queue/queue.js";

describe("storage failures do not suspend a healthy WhatsApp session", () => {
  beforeEach(() => { db.updates.length = 0; db.rpc.mockReset(); db.rpc.mockResolvedValue({ data: null, error: null }); });
  function queue() {
    const q: any = new GlobalSendQueue({ envios: { stabilityColumns: true }, envios_grupo: { stabilityColumns: true } });
    q.recalc = vi.fn();
    q.syncOfferDelivery = vi.fn();
    return q;
  }
  const row = { id: "missing-image", attempts: 0, claim_token: "claim", processing_lease_version: 1, whatsapp_session_id: "healthy-session", lote_id: "batch" };

  it("fails each missing-media job once without opening the circuit for subsequent scheduled jobs", async () => {
    const q = queue();
    for (let i = 0; i < 8; i++) await q.markFailure("envios_grupo", { ...row, id: `group-${i}` }, "storage.createSignedUrl: Object not found", "DATABASE_ERROR");
    expect(db.updates).toHaveLength(8);
    for (const update of db.updates) expect(update).toMatchObject({ status: "erro", attempts: 1, next_attempt_at: null, last_error_code: "MEDIA_NOT_FOUND", claim_token: null });
    expect(db.rpc).not.toHaveBeenCalled();
    expect(q.syncOfferDelivery).toHaveBeenCalledWith("group-7", "failed", "storage.createSignedUrl: Object not found");
  });

  it("retries a temporary storage outage without penalizing the WhatsApp socket", async () => {
    await queue().markFailure("envios_grupo", row, "storage.createSignedUrl: Service unavailable", "DATABASE_ERROR");
    expect(db.updates[0]).toMatchObject({ status: "pendente", last_error_code: "DATABASE_ERROR" });
    expect(db.updates[0].next_attempt_at).toEqual(expect.any(String));
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("preserves session protection for real WhatsApp failures", async () => {
    await queue().markFailure("envios_grupo", row, "Connection closed", "SEND_FAILED");
    expect(db.rpc).toHaveBeenCalledWith("record_whatsapp_session_failure", expect.objectContaining({ p_session_id: "healthy-session" }));
    expect(db.updates[0]).toMatchObject({ status: "pendente", last_error_code: "SEND_FAILED" });
  });

  it("does not suspend WhatsApp when checking the account fails", async () => {
    await queue().markFailure("envios_grupo", row, "queue.account-status: database unavailable", "DATABASE_ERROR");
    expect(db.updates[0]).toMatchObject({ status: "pendente", last_error_code: "DATABASE_ERROR" });
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("does not suspend WhatsApp when the account query times out", async () => {
    await queue().markFailure("envios_grupo", row, "queue.account-status excedeu o limite de 10000 ms.", "OPERATION_TIMEOUT");
    expect(db.updates[0]).toMatchObject({ status: "pendente", last_error_code: "OPERATION_TIMEOUT" });
    expect(db.rpc).not.toHaveBeenCalled();
  });
});
