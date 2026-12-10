import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ status: "processing", batch: [] as any[], rpcs: [] as any[], prepare: vi.fn(), send: vi.fn(), pause: vi.fn(), released: [] as string[] }));
vi.mock("@/lib/env", () => ({ env: () => ({ OFFICIAL_BROADCAST_CONCURRENCY: 1 }), appUrl: () => "https://example.com" }));
vi.mock("../modules/official-whatsapp/server/flow-processor", () => ({ prepareFlowStart: state.prepare, startFlow: state.send }));
vi.mock("../modules/official-whatsapp/server/broadcast-safety", async (original) => ({ ...await original<any>(), pauseBroadcastsOnProcessingFailure: state.pause }));
vi.mock("../modules/official-whatsapp/server/official-connections", () => ({ resolveOfficialConnection: async () => ({}), connectionIdSchema: { parse: (id: string) => id } }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: () => ({
  from: (table: string) => {
    let update: any;
    const result = () => ({ error: null, data: table === "official_broadcasts" ? { id: "b", status: state.status, flow_id: "f", connection_id: "c", dispatch_concurrency: 1 } : null });
    const q: any = { select: () => q, eq: () => q, update: (value: any) => { update = value; return q; }, in: (_: string, ids: string[]) => { if (update?.status === "queued") state.released.push(...ids); return q; }, single: async () => result(), maybeSingle: async () => result(), then: (resolve: any) => Promise.resolve(result()).then(resolve) };
    return q;
  },
  rpc: async (name: string, args: any) => { state.rpcs.push({ name, args }); return { error: null, data: name === "claim_official_broadcast_batch" ? state.batch : name === "finish_official_broadcast_batch" ? [{ has_more: !args.p_pause && state.status === "processing" }] : 1 }; }
}) }));
import { processBroadcastBatch } from "../modules/official-whatsapp/server/broadcasts";
import { OfficialWhatsAppError } from "../modules/official-whatsapp/server/errors";
beforeEach(() => {
  vi.clearAllMocks(); state.status = "processing"; state.rpcs = []; state.released = [];
  state.batch = [1, 2, 3, 4].map((i) => ({ id: String(i), phone: "5511999999999", row_data: {} }));
  state.prepare.mockResolvedValue({ prepared: true });
  state.pause.mockImplementation(async () => { state.status = "paused"; });
  state.send.mockImplementation(async (_input, _prepared, accepted) => { accepted(); return { messageId: "wamid", flowRunId: "run" }; });
});
describe("rodada persistente", () => {
  it("prepara uma vez e agrupa a atualização dos quatro destinatários", async () => {
    await processBroadcastBatch("b");
    expect(state.prepare).toHaveBeenCalledTimes(1);
    expect(state.send).toHaveBeenCalledTimes(4);
    expect(state.rpcs.find((r) => r.name === "settle_official_broadcast_recipients").args.p_results).toHaveLength(4);
    expect(state.rpcs.find((r) => r.name === "claim_official_broadcast_batch").args.p_limit).toBe(4);
  });
  it.each([{ code: 131048, httpStatus: 400 }, { code: 130429, httpStatus: 429 }, { code: 132015, httpStatus: 400 }])("registra restrição %j e continua os próximos contatos", async (meta) => {
    state.send.mockRejectedValueOnce(new OfficialWhatsAppError("META_SEND_ERROR", "restricted", meta));
    expect(await processBroadcastBatch("b")).toEqual({ hasMore: true });
    expect(state.send).toHaveBeenCalledTimes(4);
    expect(state.pause).not.toHaveBeenCalled();
    expect(state.released).toEqual([]);
    const results = state.rpcs.find((r) => r.name === "settle_official_broadcast_recipients").args.p_results;
    expect(results.filter((r: any) => r.status === "failed")).toHaveLength(1);
    expect(results.filter((r: any) => r.status === "accepted")).toHaveLength(3);
    expect(state.rpcs.find((r) => r.name === "finish_official_broadcast_batch").args.p_pause).toBe(false);
  });
  it("não converte falha local após aceitação em falha reenviável", async () => {
    state.send.mockImplementation(async (_input, _prepared, accepted) => { accepted(); throw new Error("log failed"); });
    await expect(processBroadcastBatch("b")).rejects.toThrow("log failed");
    expect(state.rpcs.some((r) => r.name === "finish_official_broadcast_batch")).toBe(false);
    expect(state.rpcs.some((r) => r.name === "settle_official_broadcast_recipients")).toBe(false);
    expect(state.pause).toHaveBeenCalledWith("c");
  });
  it("não reserva contatos quando a preparação falha", async () => {
    state.prepare.mockRejectedValue(new Error("template unavailable"));
    await expect(processBroadcastBatch("b")).rejects.toThrow("template unavailable");
    expect(state.rpcs).toEqual([]);
    expect(state.pause).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });
});
