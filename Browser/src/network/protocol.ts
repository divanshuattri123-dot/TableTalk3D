import type { GameAction, GameState } from "../engine/types";

export interface BotChatTurn {
  question: string;
  reply: string;
  speaker?: "you" | "another";
  speakerLabel?: string;
}
export type BotChatTone =
  | "calm"
  | "playful"
  | "firm"
  | "pleased"
  | "disappointed"
  | "surprised"
  | "deadpan"
  | "excited"
  | "relieved"
  | "frustrated";
export function botChatTone(value: string | undefined): BotChatTone | undefined {
  switch (value) {
    case "calm":
    case "playful":
    case "firm":
    case "pleased":
    case "disappointed":
    case "surprised":
    case "deadpan":
    case "excited":
    case "relieved":
    case "frustrated":
      return value;
  }
}
export type BotChatLanguage = "en-IN" | "hi-IN";
export function botChatLanguage(value: unknown): BotChatLanguage | undefined {
  return value === "en-IN" || value === "hi-IN" ? value : undefined;
}
export function hindiText(text: string) {
  return /\p{Script=Devanagari}/u.test(text);
}

const ROMAN_HINDI_CUES = /\b(?:kyun|kyu|kyon|itni|itna|itne|boli|daam|chaal|kismat|sauda|sasta|mehnga|nahi|nahin|haan|arre|arey|yaar|bhai|kitne|kitna|batao|karo|karogi|karoge|mat|khao|dekho|chalo|maan|jao|aakhri|rupaiye|rupaye|rupiye|becho|khareed|kharid|lagao|laga|rahe|rahi|ho|hai|kya|tum|aap|mera|meri|tera|teri|thoda|zyada|jyada|kam|pakka|sahi|mazak|mazaak|khel|paise|paisa|dhai|sau|dedo|lelo|kiraya|bolo|suno|accha|achha|theek|thik|sirf|mein|kaise|kaisa|kaisi|abhi|bahut|namaste|namaskar)\b/gi;

export function hinglishHindiCue(text: string): boolean {
  if (hindiText(text)) return true;
  const matches = text.match(ROMAN_HINDI_CUES);
  return (matches?.length ?? 0) >= 2;
}

export type BotMicroCue = "amused" | "sigh" | "gasp" | "chime";

export interface BotChatEntry extends BotChatTurn {
  requestId: string;
  botId: string;
  playerId: string;
  language?: BotChatLanguage;
  tone?: BotChatTone;
  commentHi?: string;
  targetPlayerId?: string;
  eventKind?: "trade" | "auction" | "jail" | "roll" | "rent" | "win";
  microCue?: BotMicroCue;
  audioPath?: string;
  audioPathHi?: string;
  audioDataUrl?: string;
  audioLanguage?: BotChatLanguage;
}
export const BOT_QUESTION_LIMIT = 320;
export const BOT_REPLY_LIMIT = 560;
export const BOT_CHAT_CONTEXT_TURNS = 6;

export type BotChatRequest = {
  type: "bot_chat";
  requestId: string;
  botId: string;
  text: string;
  history: BotChatTurn[];
  language?: BotChatLanguage;
};

export type VoicePeer = { id: string; playerId: string; muted: boolean };
export type VoiceSignal =
  | { description: { type: "offer" | "answer"; sdp: string } }
  | { candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null } };
export type VoiceClientMessage =
  | { type: "voice_join"; muted: boolean }
  | { type: "voice_leave" }
  | { type: "voice_mute"; muted: boolean }
  | { type: "voice_signal"; to: string; signal: VoiceSignal };
export type VoiceTranscribeRequest = {
  type: "voice_transcribe";
  requestId: string;
  audio: string;
  language?: BotChatLanguage;
};
export type VoiceServerMessage =
  | { type: "voice_roster"; self: string; peers: VoicePeer[] }
  | { type: "voice_signal"; from: string; signal: VoiceSignal };

export type ClientMessage = { type: "action"; action: GameAction; id?: string } | { type: "sync" } | BotChatRequest | VoiceTranscribeRequest | VoiceClientMessage;
export type ServerMessage = { type: "state"; state: GameState; ackId?: string; botChat?: true; voiceChat?: true }
  | { type: "error"; message: string; id?: string; retryable?: boolean }
  | { type: "bot_chat_reply"; entry: BotChatEntry }
  | { type: "bot_chat_error"; requestId: string; message: string }
  | { type: "voice_transcript"; requestId: string; text: string; language?: BotChatLanguage }
  | VoiceServerMessage;
export type ConnectionState = "connecting" | "connected" | "reconnecting" | "offline";
