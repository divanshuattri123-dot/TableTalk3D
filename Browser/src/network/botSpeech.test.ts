import { describe, expect, it, vi } from "vitest";
import {
  AURA1_TTS_MODEL,
  AURA2_TTS_MODEL,
  bytesToDataUrl,
  canSynthesizeOnServer,
  pcm24kToWav,
  prepareServerSpeechText,
  RoomVoiceClipCache,
  synthesizeBotSpeechStream,
} from "../../party/botSpeech";

describe("server neural bot speech synthesis", () => {
  it("gates server TTS by language and available provider and cleans spoken text", () => {
    expect(canSynthesizeOnServer("Hey Tara, ready to trade?", true, false)).toBe(true);
    expect(canSynthesizeOnServer("अरे तारा, ढाई सौ फाइनल है?", true, false)).toBe(false);
    expect(canSynthesizeOnServer("Tara, dhai sau final hai?", true, false, "hi-IN")).toBe(false);
    expect(canSynthesizeOnServer("अरे तारा, ढाई सौ फाइनल है?", false, true)).toBe(true);
    expect(prepareServerSpeechText("[playful] ₹350 — deal!", "en-IN")).toBe("350 rupees, deal!");
    expect(prepareServerSpeechText("[firm] ₹250 — बहुत कम है।", "hi-IN")).toBe("250 रुपये, बहुत कम है।");
  });

  it("synthesizes fast Deepgram Aura-1 MP3 first and falls back to Aura-2 cleanly", async () => {
    const mp3 = new Uint8Array(512).fill(0xff);
    const run = vi.fn(async (model: string) => {
      if (model === AURA1_TTS_MODEL) {
        return new Response(mp3, { status: 200, headers: { "Content-Type": "audio/mpeg" } });
      }
      throw new Error("unexpected");
    });
    const res = await synthesizeBotSpeechStream(
      { botId: "ai-3", text: "Wait, 250?", language: "en-IN", tone: "playful", expiresAt: Date.now() + 10_000 },
      { ai: { run } },
    );
    expect(res && "bytes" in res && res.bytes.byteLength === 512).toBe(true);
    expect(run).toHaveBeenCalledWith(AURA1_TTS_MODEL, { text: "Wait, 250?", speaker: "asteria" }, { returnRawResponse: true });

    const fallbackRun = vi.fn(async (model: string) => {
      if (model === AURA1_TTS_MODEL) throw new Error("quota");
      return new Response(mp3, { status: 200, headers: { "Content-Type": "audio/mpeg" } });
    });
    const fallbackRes = await synthesizeBotSpeechStream(
      { botId: "ai-2", text: "Nice try.", language: "en-IN", tone: "deadpan", expiresAt: Date.now() + 10_000 },
      { ai: { run: fallbackRun } },
    );
    expect(fallbackRes && "stream" in fallbackRes).toBe(true);
    expect(fallbackRun).toHaveBeenCalledWith(AURA2_TTS_MODEL, { text: "Nice try.", speaker: "apollo" }, { returnRawResponse: true });
  });

  it("supports Gemini 3.8 Flash TTS for Hindi & English and wraps 24kHz PCM into valid WAV", async () => {
    const pcm = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const wav = pcm24kToWav(pcm);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe("WAVE");
    expect(wav.byteLength).toBe(44 + pcm.byteLength);

    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: btoa(String.fromCharCode(...pcm)) },
          }],
        },
      }],
    }), { status: 200 }));
    const res = await synthesizeBotSpeechStream(
      { botId: "ai-1", text: "चलो सौदा पक्का!", language: "hi-IN", tone: "relieved", expiresAt: Date.now() + 10_000 },
      { geminiApiKey: "test-key", fetcher: fetcher as unknown as typeof fetch },
    );
    expect(res && "bytes" in res && res.contentType === "audio/wav").toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("shares one synthesis between simultaneous listeners and keeps delivery tones separate", async () => {
    const cache = new RoomVoiceClipCache();
    const clip = { botId: "ai-1", text: "Nice try.", language: "en-IN" as const, tone: "deadpan" as const, expiresAt: Date.now() + 5000 };
    const build = vi.fn(async () => ({ bytes: new Uint8Array([1, 2, 3]), contentType: "audio/mpeg" }));
    const [first, second] = await Promise.all([cache.getOrSynthesize(clip, build), cache.getOrSynthesize(clip, build)]);
    expect(first).toBe(second);
    expect(first?.bytes).toEqual(new Uint8Array([1, 2, 3]));
    expect(build).toHaveBeenCalledTimes(1);
    expect(cache.getCachedAudio({ ...clip, tone: "surprised" })).toBeUndefined();
  });

  it("deduplicates room voice clips by text key and expires stale clips", () => {
    const cache = new RoomVoiceClipCache();
    cache.register("c1", { botId: "ai-1", text: "Hello!", language: "en-IN", tone: "pleased" }, 1_000);
    const clip = cache.getClip("c1", 2_000)!;
    expect(clip.text).toBe("Hello!");
    cache.saveCachedAudio(clip, new Uint8Array([1, 2, 3]), "audio/mpeg", 2_000);
    expect(cache.getCachedAudio(clip, 3_000)?.bytes).toEqual(new Uint8Array([1, 2, 3]));
    expect(cache.getClip("c1", 60_000)).toBeUndefined();
    expect(bytesToDataUrl(new Uint8Array([65, 66, 67]), "audio/mpeg")).toBe("data:audio/mpeg;base64,QUJD");
  });
});
