import { spawnSync } from "child_process";
import { describe, expect, it } from "vitest";
import { buildBaileysMessage, convertVoiceToOpus } from "../utils/media.js";

describe("group audio dispatch", () => {
  it("converts an uploaded audio file to mono Ogg/Opus and sends it with the matching MIME type", async () => {
    const source = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=0.2", "-ac", "2", "-f", "wav", "pipe:1"]);
    expect(source.status).toBe(0);

    const audio = await convertVoiceToOpus(source.stdout);
    const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,channels", "-of", "json", "pipe:0"], { input: audio });
    expect(probe.status).toBe(0);
    expect(JSON.parse(probe.stdout.toString()).streams[0]).toMatchObject({ codec_name: "opus", channels: 1 });
    expect(buildBaileysMessage({ tipo: "audio", mime_type: "audio/ogg" }, audio)).toEqual({ audio, mimetype: "audio/ogg; codecs=opus" });
  });
});
