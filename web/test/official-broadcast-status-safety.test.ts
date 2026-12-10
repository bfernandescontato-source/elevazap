import { beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ lookup: vi.fn(), tables: [] as string[], updates: [] as any[] }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: () => ({ from: (table: string) => {
  state.tables.push(table);
  const q: any = { select: () => q, eq: () => q, limit: () => q, maybeSingle: state.lookup, update: (values: any) => { state.updates.push(values); return q; }, then: (resolve: any) => Promise.resolve({ error: null }).then(resolve) }; return q;
} }) }));
import { applyMetaMessageStatus } from "../modules/official-whatsapp/server/messages-store";
beforeEach(() => { vi.clearAllMocks(); state.tables = []; state.updates = []; state.lookup.mockResolvedValue({ data: { status: "accepted", connection_id: "account-b" }, error: null }); });
it.each([131048, 130429, 132015])("registra falha %s do webhook sem pausar campanhas", async (code) => {
  expect(await applyMetaMessageStatus({ id: "wamid", status: "failed", errors: [{ code }] }, "account-b")).toEqual({ matched: true, ignored: false });
  expect(state.updates).toHaveLength(2);
  expect(state.updates[0].status).toBe("failed");
  expect(state.tables).not.toContain("official_broadcasts");
});
it("webhook anterior ao log aguarda correlação sem alterar campanhas", async () => {
  state.lookup.mockResolvedValue({ data: null, error: null });
  expect(await applyMetaMessageStatus({ id: "wamid", status: "failed", errors: [{ code: 131048 }] }, "account-b")).toEqual({ matched: false, ignored: false });
  expect(state.tables).not.toContain("official_broadcasts");
});
