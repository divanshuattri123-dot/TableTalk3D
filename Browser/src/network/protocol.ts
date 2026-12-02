import type { GameAction, GameState } from "../engine/types";

export interface BotChatTurn { question: string; reply: string; speaker?: "you" | "another" }
export type BotChatTone = "calm" | "playful" | "firm" | "pleased" | "disappointed" | "surprised";
export function botChatTone(value: string | undefined): BotChatTone | undefined {
  switch (value) {
    case "calm": case "playful": case "firm": case "pleased": case "disappointed": case "surprised": return value;
  }
}
export type BotChatLanguage = "en-IN" | "hi-IN";
export function botChatLanguage(value: unknown): BotChatLanguage | undefined {
  return value === "en-IN" || value === "hi-IN" ? value : undefined;
}
export function hindiText(text: string) {
  return /\p{Script=Devanagari}/u.test(text);
}
export interface BotChatEntry extends BotChatTurn {
  requestId: string; botId: string; playerId: string; language?: BotChatLanguage; tone?: BotChatTone; commentHi?: string;
}
export const BOT_QUESTION_LIMIT = 320;
export const BOT_REPLY_LIMIT = 560;
export const BOT_CHAT_CONTEXT_TURNS = 3;

export type BotChatRequest = {
  type: "bot_chat"; requestId: string; botId: string; text: string; history: BotChatTurn[]; language?: BotChatLanguage;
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
export type VoiceServerMessage =
  | { type: "voice_roster"; self: string; peers: VoicePeer[] }
  | { type: "voice_signal"; from: string; signal: VoiceSignal };

export type ClientMessage = { type: "action"; action: GameAction; id?: string } | { type: "sync" } | BotChatRequest | VoiceClientMessage;
export type ServerMessage = { type: "state"; state: GameState; ackId?: string; botChat?: true; voiceChat?: true }
  | { type: "error"; message: string; id?: string; retryable?: boolean }
  | { type: "bot_chat_reply"; entry: BotChatEntry }
  | { type: "bot_chat_error"; requestId: string; message: string } | VoiceServerMessage;
export type ConnectionState = "connecting" | "connected" | "reconnecting" | "offline";
