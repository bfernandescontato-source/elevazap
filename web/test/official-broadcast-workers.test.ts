import { describe, expect, it, vi } from "vitest";
import { runBroadcastWorkers } from "../modules/official-whatsapp/server/broadcast-workers";

vi.mock("@/lib/supabase", () => ({ supabaseAdmin: vi.fn() }));

describe("trabalhadores do disparo oficial", () => {
  it("continua ocupando trabalhadores enquanto um contato lento está em voo", async () => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => { release = resolve; });
    const seen: number[] = [];
    const work = runBroadcastWorkers([1, 2, 3, 4], 2, async () => true, async (item) => {
      seen.push(item);
      if (item === 1) await slow;
      if (item === 4) release();
    });
    expect(await work).toEqual([]);
    expect(seen).toEqual([1, 2, 3, 4]);
  });
  it("respeita concorrência e não repete destinatários", async () => {
    let active = 0, peak = 0;
    const seen: number[] = [];
    const items = Array.from({ length: 240 }, (_, i) => i);
    await runBroadcastWorkers(items, 20, async () => true, async (item) => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 1));
      seen.push(item); active--;
    });
    expect(peak).toBe(20);
    expect(new Set(seen).size).toBe(240);
  });
  it("devolve só quem não começou ao pausar", async () => {
    let running = true;
    const sent: number[] = [];
    const unstarted = await runBroadcastWorkers([1, 2, 3], 1, async () => running, async (item) => { sent.push(item); running = false; });
    expect(sent).toEqual([1]);
    expect(unstarted).toEqual([2, 3]);
  });
  it("aguarda envios em voo ao encontrar uma falha local", async () => {
    let finished = false;
    const work = runBroadcastWorkers([1, 2, 3], 2, async () => true, async (item) => {
      if (item === 1) throw new Error("db unavailable");
      await new Promise((r) => setTimeout(r, 5)); finished = true;
    });
    await expect(work).rejects.toThrow("db unavailable");
    expect(finished).toBe(true);
  });
});

