import { fetchLatestBaileysVersion, fetchLatestWaWebVersion } from "@whiskeysockets/baileys";

type BaileysVersion = Awaited<ReturnType<typeof fetchLatestBaileysVersion>>["version"];

// Versão do WhatsApp Web aceita em 01/12/2026. Só é usada se as duas buscas falharem.
// A versão do GitHub do Baileys (2.3000.1043857760) passou a ser recusada com 405
// ("Connection Failure") nesse dia, derrubando todos os números.
const KNOWN_GOOD_VERSION: BaileysVersion = [2, 3000, 1056670190];
const REFRESH_MS = 6 * 60 * 60 * 1000;

let versionPromise: Promise<BaileysVersion> | null = null;
let fetchedAt = 0;

function envVersion(): BaileysVersion | null {
  const raw = process.env.WHATSAPP_WA_VERSION?.trim();
  if (!raw) return null;
  const parts = raw.split(".").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isInteger(part) || part < 0)) return null;
  return parts as BaileysVersion;
}

async function resolveVersion(): Promise<BaileysVersion> {
  const forced = envVersion();
  if (forced) return forced;
  // Mesma fonte do Evolution: a revisão atual publicada pelo próprio web.whatsapp.com.
  const web = await fetchLatestWaWebVersion({ timeout: 10_000 }).catch(() => null);
  if (web?.isLatest) return web.version;
  const github = await fetchLatestBaileysVersion({ timeout: 10_000 }).catch(() => null);
  if (github?.isLatest && github.version[2] >= KNOWN_GOOD_VERSION[2]) return github.version;
  return KNOWN_GOOD_VERSION;
}

export function getBaileysVersion() {
  if (!versionPromise || Date.now() - fetchedAt > REFRESH_MS) {
    fetchedAt = Date.now();
    versionPromise = resolveVersion().catch((error) => {
      versionPromise = null;
      throw error;
    });
  }
  return versionPromise;
}
