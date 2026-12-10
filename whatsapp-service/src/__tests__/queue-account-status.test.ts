import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ account: null as null | { status: string }, error: null as null | { message: string; code: string }, rpc: vi.fn() }));
vi.mock("../supabase.js", () => ({ supabase: {
  rpc: db.rpc,
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.account, error: db.error }) }) }) })
} }));
vi.mock("../senders/runtime.js", () => ({ getSenderSock: vi.fn(), getSenderSockById: vi.fn() }));
import { GlobalSendQueue } from "../queue/queue.js";

describe("account lookup during dispatch", () => {
  beforeEach(() => { db.account = null; db.error = null; db.rpc.mockReset(); });

  function setup() {
    const queue: any = new GlobalSendQueue({ envios: { stabilityColumns: true }, envios_grupo: { stabilityColumns: true } });
    const row = { id: "job", account_id: "account" };
    db.rpc.mockResolvedValue({ data: row, error: null });
    queue.hasValidLease = vi.fn(async () => true);
    queue.markFailure = vi.fn();
    queue.execute = vi.fn();
    return { queue, row, item: { kind: "envio", id: "job", whatsapp_session_id: "session", claim_token: "claim", lease_version: 1 } };
  }

  it("keeps database failures distinct from an inactive subscription and does not send", async () => {
    const { queue, row, item } = setup();
    db.error = { message: "database unavailable", code: "57014" };
    await queue.process(item);
    expect(queue.execute).not.toHaveBeenCalled();
    expect(queue.markFailure).toHaveBeenCalledWith("envios", row, "queue.account-status: database unavailable", "57014");
  });

  it("still blocks an account confirmed inactive", async () => {
    const { queue, row, item } = setup();
    db.account = { status: "inactive" };
    await queue.process(item);
    expect(queue.execute).not.toHaveBeenCalled();
    expect(queue.markFailure).toHaveBeenCalledWith("envios", row, "Assinatura inativa; envio bloqueado.", undefined);
  });
});
