import { hindiText } from "../src/network/protocol";
import type { BotChatLanguage, BotChatTone } from "../src/network/protocol";

export const AURA2_TTS_MODEL = "@cf/deepgram/aura-2-en";
export const AURA1_TTS_MODEL = "@cf/deepgram/aura-1";
export const GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";

// Studio conversational speakers matched to each character's personality.
const AURA2_SPEAKERS: Record<string, string> = {
  "ai-1": "helena",  // Mira: warm, thoughtful, observant
  "ai-2": "apollo",  // Arjun: calm, steady, dry deadpan humour
  "ai-3": "thalia",  // Tara: lively, expressive, quick comebacks
  "ai-4": "orion",   // Kabir
  "ai-5": "athena",  // Zoya
  "ai-6": "zeus",    // Dev
};

const AURA1_SPEAKERS: Record<string, string> = {
  "ai-1": "luna",
  "ai-2": "orion",
  "ai-3": "asteria",
  "ai-4": "arcas",
  "ai-5": "stella",
  "ai-6": "angus",
};

const GEMINI_SPEAKERS: Record<string, string> = {
  "ai-1": "Kore",    // Mira: warm, expressive across Hindi, Hinglish, and English
  "ai-2": "Charon",  // Arjun: calm, dry male voice across Hindi, Hinglish, and English
  "ai-3": "Aoede",   // Tara: lively, quick female voice across Hindi, Hinglish, and English
  "ai-4": "Puck",    // Kabir
  "ai-5": "Leda",    // Zoya
  "ai-6": "Fenrir",  // Dev
};

const GEMINI_TONE_DIRECTION: Record<BotChatTone, string> = {
  calm: "Say calmly and naturally like a friend at a board game:",
  playful: "Say playfully with a warm teasing smile:",
  firm: "Say firmly and confidently, holding your ground:",
  pleased: "Say warmly and happily:",
  disappointed: "Say with a light, playful sigh of disappointment:",
  surprised: "Say with genuine amused surprise:",
  deadpan: "Say completely deadpan and straight-faced with dry humour:",
  excited: "Say with genuine excitement and energy:",
  relieved: "Say with warm, genuine relief:",
  frustrated: "Say with lively playful indignation:",
};

export interface VoiceClipMeta {
  botId: string;
  text: string;
  language: BotChatLanguage;
  tone?: BotChatTone;
  expiresAt: number;
}

export interface CachedAudioBytes {
  bytes: Uint8Array;
  contentType: string;
  expiresAt: number;
}

interface TtsAiRunner {
  run(model: string, input: Record<string, unknown>, options?: { returnRawResponse?: boolean }): Promise<unknown>;
}

export function prepareServerSpeechText(text: string, language: BotChatLanguage = "en-IN"): string {
  const unit = language === "hi-IN" ? " रुपये" : " rupees";
  return text
    .replace(/\[[^\]]+\]\s*/g, "")
    .replace(/[*_`~#]+/g, "")
    .replace(/₹\s*(\d[\d,]*)/g, (_, num: string) => `${num.replace(/,/g, "")}${unit}`)
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Returns true if the server can synthesize studio-grade neural audio for this line.
 * - With GEMINI_API_KEY: speaks Hindi, Hinglish, AND English via Gemini 3.8 Flash TTS.
 * - With Workers AI only: speaks all English lines via streaming Deepgram Aura-2 / Aura-1.
 */
export function canSynthesizeOnServer(text: string, hasAi: boolean, hasGeminiKey: boolean, language?: BotChatLanguage): boolean {
  const cleaned = text.trim();
  if (!cleaned || cleaned.length > 420) return false;
  if (hasGeminiKey) return true;
  return hasAi && language !== "hi-IN" && !hindiText(cleaned);
}

/** Wraps raw 24kHz 16-bit mono PCM bytes from Gemini TTS into a standard browser-playable WAV container. */
export function pcm24kToWav(pcm: Uint8Array): Uint8Array {
  const sampleRate = 24_000;
  const wav = new Uint8Array(44 + pcm.byteLength);
  const view = new DataView(wav.buffer);
  const write = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(offset + i, s.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, pcm.byteLength, true);
  wav.set(pcm, 44);
  return wav;
}

function decodeBase64Bytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function synthesizeGeminiTts(
  apiKey: string,
  meta: VoiceClipMeta,
  fetcher: typeof fetch = fetch,
): Promise<{ bytes: Uint8Array; contentType: string } | undefined> {
  const voiceName = GEMINI_SPEAKERS[meta.botId] ?? "Kore";
  const direction = GEMINI_TONE_DIRECTION[meta.tone ?? "calm"] ?? GEMINI_TONE_DIRECTION.calm;
  const spoken = prepareServerSpeechText(meta.text, meta.language);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetcher(endpoint, {
    method: "POST",
    signal: AbortSignal.timeout(2_400),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: `${direction} "${spoken}"` }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } },
        },
      },
    }),
  });
  if (!res.ok) return undefined;
  const json = await res.json() as {
    candidates?: Array<{
      content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    }>;
  };
  const inline = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
  if (!inline?.data) return undefined;
  const raw = decodeBase64Bytes(inline.data);
  if (!raw.byteLength) return undefined;
  const mime = (inline.mimeType ?? "").toLowerCase();
  if (mime.includes("wav") || mime.includes("mpeg") || mime.includes("mp3") || mime.includes("ogg")) {
    return { bytes: raw, contentType: inline.mimeType ?? "audio/wav" };
  }
  return { bytes: pcm24kToWav(raw), contentType: "audio/wav" };
}

export async function synthesizeBotSpeechStream(
  meta: VoiceClipMeta,
  deps: { ai?: TtsAiRunner; geminiApiKey?: string; fetcher?: typeof fetch },
): Promise<{ stream: ReadableStream<Uint8Array>; contentType: string } | { bytes: Uint8Array; contentType: string } | undefined> {
  // 1. Google Gemini 3.8 Flash TTS (if configured): expressive native Hindi, Hinglish, AND English voices.
  if (deps.geminiApiKey) {
    try {
      const gemini = await synthesizeGeminiTts(deps.geminiApiKey, meta, deps.fetcher);
      if (gemini) return gemini;
    } catch {
      // Fall through to Workers AI Aura for English or client neural TTS for Hindi.
    }
  }

  // 2. Cloudflare Workers AI Deepgram Aura-1 (~600–780ms complete studio MP3 -> instant <audio> start on Chrome/Edge/Safari/iOS!)
  //    with automatic Aura-2 fallback.
  if (!deps.ai || meta.language === "hi-IN" || hindiText(meta.text)) return undefined;
  const spoken = prepareServerSpeechText(meta.text, "en-IN");
  if (!spoken) return undefined;

  const aura1Speaker = AURA1_SPEAKERS[meta.botId] ?? "luna";
  try {
    const raw = await deps.ai.run(AURA1_TTS_MODEL, { text: spoken, speaker: aura1Speaker }, { returnRawResponse: true });
    if (raw instanceof Response && raw.ok) {
      const bytes = new Uint8Array(await raw.arrayBuffer());
      if (bytes.byteLength > 256) {
        return { bytes, contentType: raw.headers.get("content-type") || "audio/mpeg" };
      }
    }
  } catch {
    // Fall back to Aura-2 below.
  }

  const aura2Speaker = AURA2_SPEAKERS[meta.botId] ?? "helena";
  try {
    const raw = await deps.ai.run(AURA2_TTS_MODEL, { text: spoken, speaker: aura2Speaker }, { returnRawResponse: true });
    if (raw instanceof Response && raw.ok && raw.body) {
      return { stream: raw.body, contentType: raw.headers.get("content-type") || "audio/mpeg" };
    }
  } catch {
    // Client will fall back seamlessly to browser neural SpeechSynthesis.
  }
  return undefined;
}

const SYNTHESIS_TIMEOUT_MS = 4_800;
const MAX_AUDIO_BYTES = 350_000;

async function limitSynthesis<T>(work: () => Promise<T>): Promise<T | undefined> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<undefined>(resolve => { timer = setTimeout(resolve, SYNTHESIS_TIMEOUT_MS); })
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const CLIP_TTL_MS = 45_000;
const AUDIO_CACHE_TTL_MS = 180_000;
const MAX_CLIPS = 28;
const MAX_CACHED_AUDIO = 16;

export class RoomVoiceClipCache {
  private clips = new Map<string, VoiceClipMeta>();
  private audioByTextKey = new Map<string, CachedAudioBytes>();

  private inFlight = new Map<string, Promise<CachedAudioBytes | undefined>>();

  private textKey(meta: Pick<VoiceClipMeta, "botId" | "text" | "language" | "tone">) {
    return `${meta.botId}:${meta.language}:${meta.tone ?? "calm"}:${meta.text.trim()}`;
  }

  register(clipId: string, meta: Omit<VoiceClipMeta, "expiresAt">, now = Date.now()) {
    this.prune(now);
    this.clips.set(clipId, { ...meta, expiresAt: now + CLIP_TTL_MS });
    while (this.clips.size > MAX_CLIPS) {
      const oldest = this.clips.keys().next().value;
      if (oldest) this.clips.delete(oldest);
      else break;
    }
  }

  getClip(clipId: string, now = Date.now()): VoiceClipMeta | undefined {
    const clip = this.clips.get(clipId);
    if (!clip || clip.expiresAt <= now) {
      if (clip) this.clips.delete(clipId);
      return undefined;
    }
    return clip;
  }

  getCachedAudio(meta: Pick<VoiceClipMeta, "botId" | "text" | "language" | "tone">, now = Date.now()): CachedAudioBytes | undefined {
    const key = this.textKey(meta);
    const entry = this.audioByTextKey.get(key);
    if (!entry || entry.expiresAt <= now) {
      if (entry) this.audioByTextKey.delete(key);
      return undefined;
    }
    return entry;
  }

  saveCachedAudio(meta: Pick<VoiceClipMeta, "botId" | "text" | "language" | "tone">, bytes: Uint8Array, contentType: string, now = Date.now()) {
    if (!bytes.byteLength || bytes.byteLength > MAX_AUDIO_BYTES) return;
    this.prune(now);
    const key = this.textKey(meta);
    this.audioByTextKey.set(key, { bytes, contentType, expiresAt: now + AUDIO_CACHE_TTL_MS });
    while (this.audioByTextKey.size > MAX_CACHED_AUDIO) {
      const oldest = this.audioByTextKey.keys().next().value;
      if (oldest) this.audioByTextKey.delete(oldest);
      else break;
    }
  }

  getOrSynthesize(meta: VoiceClipMeta, build: () => Promise<{ bytes: Uint8Array; contentType: string } | undefined>) {
    const cached = this.getCachedAudio(meta);
    if (cached) return Promise.resolve(cached);
    const key = this.textKey(meta);
    const pending = this.inFlight.get(key);
    if (pending) return pending;

    // Every listener hears the same audio without paying for separate inference requests.
    const task = limitSynthesis(build).then(result => {
      if (result) this.saveCachedAudio(meta, result.bytes, result.contentType);
      return this.getCachedAudio(meta);
    }).finally(() => { this.inFlight.delete(key); });
    this.inFlight.set(key, task);
    return task;
  }

  private prune(now: number) {
    for (const [id, clip] of this.clips) {
      if (clip.expiresAt <= now) this.clips.delete(id);
    }
    for (const [key, audio] of this.audioByTextKey) {
      if (audio.expiresAt <= now) this.audioByTextKey.delete(key);
    }
  }
}

export const INLINE_AUDIO_MAX_BYTES = 75_000;

/** Encodes small synthesized MP3/WAV bytes into a data URL for zero-round-trip <audio> playback from RAM. */
export function bytesToDataUrl(bytes: Uint8Array, contentType: string): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return `data:${contentType};base64,${btoa(binary)}`;
}

export async function collectStreamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value?.byteLength) {
        chunks.push(value);
        total += value.byteLength;
        if (total > MAX_AUDIO_BYTES) {
          void reader.cancel().catch(() => undefined);
          throw new Error("Bot audio exceeded the response size limit.");
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
