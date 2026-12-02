import { botChatLanguage, hindiText } from "../src/network/protocol";
import type { BotChatLanguage, VoiceTranscribeRequest } from "../src/network/protocol";

export const VOICE_FAST_STT_MODEL = "@cf/deepgram/nova-3";
export const VOICE_STT_MODEL = "@cf/openai/whisper-large-v3-turbo";

const MIN_AUDIO_BASE64 = 600;
const MAX_AUDIO_BASE64 = 340_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/=]+$/;

// Known STT silence/noise hallucinations when fed very short ambient clicks.
const SILENCE_HALLUCINATIONS = /^(?:thanks?(?:\s+for\s+watching)?\.?|thank\s+you(?:\s+for\s+watching)?\.?|you\.?|bye\.?|subtitles\s+by.*|amara\.org|\[.*\]|\.+)$/i;

interface SttRunner {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export function readVoiceTranscribe(input: unknown): VoiceTranscribeRequest | undefined {
  if (!input || typeof input !== "object") return undefined;
  const value = input as Partial<VoiceTranscribeRequest>;
  if (value.type !== "voice_transcribe" || typeof value.requestId !== "string" || !value.requestId || value.requestId.length > 100) {
    return undefined;
  }
  if (typeof value.audio !== "string") return undefined;
  const audio = value.audio.trim();
  if (audio.length < MIN_AUDIO_BASE64 || audio.length > MAX_AUDIO_BASE64 || !BASE64_PATTERN.test(audio)) {
    return undefined;
  }
  return {
    type: "voice_transcribe",
    requestId: value.requestId,
    audio,
    language: botChatLanguage(value.language),
  };
}

function decodeBase64ToStream(base64: string): ReadableStream<Uint8Array> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function cleanTranscript(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.length < 2 || SILENCE_HALLUCINATIONS.test(cleaned)) return "";
  return cleaned.slice(0, 320);
}

export async function transcribeVoiceClip(
  ai: SttRunner,
  request: VoiceTranscribeRequest,
  tableLanguage?: "auto" | "en-IN" | "hi-IN",
): Promise<{ text: string; language?: BotChatLanguage }> {
  // Fast path: Deepgram Nova-3 (~530–880ms, 2-3x faster than Whisper, supports Hindi+English 'multi' code-switching).
  const novaLang = tableLanguage === "en-IN" ? "en" : "multi";
  try {
    const novaResult = await ai.run(VOICE_FAST_STT_MODEL, {
      audio: { body: decodeBase64ToStream(request.audio), contentType: "audio/wav" },
      language: novaLang,
      smart_format: true,
    });
    const novaObj = novaResult && typeof novaResult === "object"
      ? novaResult as {
          results?: {
            channels?: Array<{
              detected_language?: unknown;
              alternatives?: Array<{ transcript?: unknown }>;
            }>;
          };
        }
      : undefined;
    const channel = novaObj?.results?.channels?.[0];
    const novaText = cleanTranscript(channel?.alternatives?.[0]?.transcript);
    if (novaText) {
      const detected = typeof channel?.detected_language === "string" ? channel.detected_language.toLowerCase() : "";
      const language: BotChatLanguage | undefined = detected.startsWith("hi") || hindiText(novaText)
        ? "hi-IN"
        : detected.startsWith("en") ? "en-IN" : request.language;
      return { text: novaText, language };
    }
  } catch {
    // Fall back cleanly to Whisper if Nova-3 rejects or is unavailable.
  }

  // Fallback: Whisper Large v3 Turbo.
  const result = await ai.run(VOICE_STT_MODEL, {
    audio: request.audio,
    task: "transcribe",
    vad_filter: true,
    condition_on_previous_text: false,
    no_speech_threshold: 0.65,
    initial_prompt: "TableTalk3D board game with Mira, Arjun, Tara, Kabir, Zoya, Dev, मीरा, अर्जुन, तारा, Golconda Fort, बोली, दाम, चाल, किस्मत.",
  });
  const output = result && typeof result === "object"
    ? result as { text?: unknown; transcription_info?: { language?: unknown } }
    : undefined;
  const raw = cleanTranscript(output?.text);
  if (!raw) return { text: "" };
  const detected = typeof output?.transcription_info?.language === "string"
    ? output.transcription_info.language.toLowerCase()
    : "";
  const language: BotChatLanguage | undefined = detected.startsWith("hi") || hindiText(raw)
    ? "hi-IN"
    : detected.startsWith("en") ? "en-IN" : request.language;
  return { text: raw, language };
}
