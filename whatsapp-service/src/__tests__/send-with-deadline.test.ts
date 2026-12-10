import { afterEach, describe, expect, it, vi } from "vitest";
import { sendWithDeadline } from "../queue/send-with-deadline.js";
import { withTimeout } from "../utils/timeout.js";

describe("send deadlines", () => {
  afterEach(() => vi.useRealTimers());

  it("closes the captured socket on send timeout without closing a replacement", async () => {
    vi.useFakeTimers();
    const oldSocket = { end: vi.fn() }, replacement = { end: vi.fn() };
    const result = sendWithDeadline(oldSocket, new AbortController().signal, 30, () => new Promise(() => {}));
    const assertion = expect(result).rejects.toMatchObject({ operation: "whatsapp.sendMessage" });
    await vi.advanceTimersByTimeAsync(30);
    await assertion;
    expect(oldSocket.end).toHaveBeenCalledOnce();
    expect(replacement.end).not.toHaveBeenCalled();
  });

  it("never starts transmission after the overall deadline expires during preparation", async () => {
    vi.useFakeTimers();
    const send = vi.fn(async () => "sent"), sock = { end: vi.fn() };
    let continuation!: Promise<unknown>;
    const result = withTimeout("queue.item", 10, signal => {
      continuation = (async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
        return sendWithDeadline(sock, signal, 30, send);
      })();
      return continuation;
    });
    const assertion = expect(result).rejects.toMatchObject({ operation: "queue.item" });
    await vi.advanceTimersByTimeAsync(20);
    await assertion;
    await expect(continuation).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    expect(sock.end).not.toHaveBeenCalled();
  });

  it("closes an in-flight send when the overall deadline expires", async () => {
    vi.useFakeTimers();
    const sock = { end: vi.fn() };
    const result = withTimeout("queue.item", 10, signal => sendWithDeadline(sock, signal, 30, () => new Promise(() => {})));
    const assertion = expect(result).rejects.toMatchObject({ operation: "queue.item" });
    await vi.advanceTimersByTimeAsync(10);
    await assertion;
    expect(sock.end).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(30);
    expect(sock.end).toHaveBeenCalledOnce();
  });

  it("removes abort listeners after success", async () => {
    const controller = new AbortController(), sock = { end: vi.fn() };
    expect(await sendWithDeadline(sock, controller.signal, 100, async () => "sent")).toBe("sent");
    controller.abort();
    expect(sock.end).not.toHaveBeenCalled();
  });

  it("does not run success handling if an aborted transmission resolves late", async () => {
    const controller = new AbortController(), sock = { end: vi.fn() }, persist = vi.fn();
    let complete!: (value: string) => void;
    const pending = sendWithDeadline(sock, controller.signal, 1000, () => new Promise<string>(resolve => { complete = resolve; })).then(persist);
    const assertion = expect(pending).rejects.toThrow("expired");
    controller.abort(new Error("expired"));
    await assertion;
    complete("late message");
    await Promise.resolve();
    expect(persist).not.toHaveBeenCalled();
  });
});
