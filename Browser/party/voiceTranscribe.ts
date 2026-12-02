import { botChatLanguage, hindiText } from "../src/network/protocol";
import type { BotChatLanguage, VoiceTranscribeRequest } from "../src/network/protocol";

export const VOICE_STT_MODEL = "@cf/openai/whisper-large-v3-turbo";
const MIN_AUDIO_BASE64 = 600;
const MAX_AUDIO_BASE64 = 340_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/=]+$/;

// Known Whisper silence/noise hallucinations when fed very short ambient clicks.
const SILENCE_HALLUCINATIONS = /^(?:thanks?(?:\s+for\s+watching)?\.?|thank\s+you(?:\s+for\s+watching)?\.?|you\.?|bye\.?|subtitles\s+by.*|amara\.org|\[.*\]|\.+)$/i;

interface WhisperModel {
  run(model: typeof VOICE_STT_MODEL, input: {
    audio: string;
    task?: "transcribe" | "translate";
    language?: string;
    vad_filter?: boolean;
    initial_prompt?: string;
    condition_on_previous_text?: boolean;
    no_speech_threshold?: number;
  }): Promise<unknown>;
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

export async function transcribeVoiceClip(
  ai: WhisperModel,
  request: VoiceTranscribeRequest,
): Promise<{ text: string; language?: BotChatLanguage }> {
  const result = await ai.run(VOICE_STT_MODEL, {
    audio: request.audio,
    task: "transcribe",
    vad_filter: true,
    condition_on_previous_text: false,
    no_speech_threshold: 0.65,
    initial_prompt: "TableTalk3D board game with Mira, Arjun, Tara, Kabir, Zoya, Dev, मीरा, अर्जुन, तारा, Marine Drive, Connaught Place, trade, offer, bid, बोली, दाम, चाल, किस्मत.",
  });
  const output = result && typeof result === "object"
    ? result as { text?: unknown; transcription_info?: { language?: unknown } }
    : undefined;
  const raw = typeof output?.text === "string" ? output.text.replace(/\s+/g, " ").trim() : "";
  if (!raw || raw.length < 2 || SILENCE_HALLUCINATIONS.test(raw)) {
    return { text: "" };
  }
  const detected = typeof output?.transcription_info?.language === "string"
    ? output.transcription_info.language.toLowerCase()
    : "";
  const language: BotChatLanguage | undefined = detected.startsWith("hi") || hindiText(raw)
    ? "hi-IN"
    : detected.startsWith("en") ? "en-IN" : request.language;
  return { text: raw.slice(0, 320), language };
}
