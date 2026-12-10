import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { POST as createModel } from "@/app/api/modelos/route";
import { POST as scheduleModels } from "@/app/api/lotes/bulk-schedule/route";
import { supabaseAdmin } from "@/lib/supabase";

vi.mock("@/lib/security", () => ({
  guardAdminMutation: async () => null,
  requireAccountContext: async () => ({ accountId: "account" }),
}));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: vi.fn() }));

it("copia a preferência de cada modelo importado para os envios em lote", async () => {
  const groups = [{ group_jid: "100@g.us" }, { group_jid: "200@g.us" }];
  const models: Record<string, unknown>[] = [];
  const lots: Record<string, unknown>[] = [];
  const jobs: Record<string, unknown>[] = [];
  const single = (data: unknown) => ({ select: () => ({ single: async () => ({ data }) }) });
  vi.mocked(supabaseAdmin).mockReturnValue({
    from(table: string) {
      switch (table) {
        case "modelos_mensagem":
          return {
            insert: (row: Record<string, unknown>) => {
              const model = { mention_all: false, ...row, id: crypto.randomUUID() };
              models.push(model);
              return single(model);
            },
            select: () => ({ eq: () => ({ in: async () => ({ data: models }) }) }),
          };
        case "grupos":
          return { select: () => ({ eq: () => ({ in: async () => ({ data: groups }) }) }) };
        case "whatsapp_senders": {
          const query = {
            eq: () => query,
            maybeSingle: async () => ({ data: { id: crypto.randomUUID(), session_name: "sender" } }),
          };
          return { select: () => query };
        }
        case "bulk_schedules":
          return { insert: () => single({ id: crypto.randomUUID() }) };
        case "envios_grupo_lotes":
          return { insert: (row: Record<string, unknown>) => {
            const lot = { ...row, id: crypto.randomUUID() };
            lots.push(lot);
            return single(lot);
          } };
        case "envios_grupo":
          return { insert: async (rows: Record<string, unknown>[]) => { jobs.push(...rows); return {}; } };
        default:
          throw new Error(`Tabela inesperada: ${table}`);
      }
    },
  } as unknown as ReturnType<typeof supabaseAdmin>);

  const post = (path: string, body: unknown) =>
    new NextRequest(`http://localhost${path}`, { method: "POST", body: JSON.stringify(body) });

  for (const mention_all of [true, undefined]) {
    const result = await createModel(post("/api/modelos", {
      nome: "Modelo importado",
      tipo: "imagem",
      texto: null,
      mention_all,
      media: {
        bucket: "uploads", storage_path: "foto.jpg", file_name: "foto.jpg",
        mime_type: "image/jpeg", file_size_bytes: 100,
      },
    }));
    expect(result.status).toBe(200);
  }

  const result = await scheduleModels(post("/api/lotes/bulk-schedule", {
    nome: "Modelos importados",
    group_jids: groups.map((group) => group.group_jid),
    whatsapp_sender_id: crypto.randomUUID(),
    schedules: models.map((model) => ({ modelo_id: model.id, scheduled_at: "2099-01-01T12:00:00Z" })),
  }));
  expect(result.status).toBe(200);
  expect(lots.map((lot) => lot.mention_all)).toEqual([true, false]);
  for (const [index, lot] of lots.entries()) {
    expect(jobs.filter((job) => job.lote_id === lot.id)).toEqual(groups.map((group) =>
      expect.objectContaining({ group_jid: group.group_jid, mention_all: index === 0 }),
    ));
  }
});
