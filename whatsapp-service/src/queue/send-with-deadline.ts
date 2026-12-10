import { withTimeout } from "../utils/timeout.js";

// Baileys has no send cancellation signal. Close only the captured socket;
// a replacement socket must never be closed by an older timed-out operation.
export async function sendWithDeadline<T>(sock: { end: (error?: Error) => void }, signal: AbortSignal, timeoutMs: number, send: () => Promise<T>) {
  signal.throwIfAborted();
  let ended = false;
  const close = () => {
    if (ended) return;
    ended = true;
    try { sock.end(new Error("Prazo de envio excedido.")); } catch {}
  };
  let onAbort!: () => void;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => { close(); reject(signal.reason); };
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    const result = await withTimeout("whatsapp.sendMessage", timeoutMs, () => Promise.race([send(), aborted]), close);
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
