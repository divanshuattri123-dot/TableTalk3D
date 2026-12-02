import type { GameAction, GameState } from "../engine/types";

export interface BotChatTurn { question: string; reply: string }
export interface BotChatEntry extends BotChatTurn { requestId: string; botId: string; playerId: string }
export const BOT_QUESTION_LIMIT = 320;
export const BOT_REPLY_LIMIT = 560;
export const BOT_CHAT_CONTEXT_TURNS = 3;

export type BotChatRequest = {
  type: "bot_chat"; requestId: string; botId: string; text: string; history: BotChatTurn[];
};

export type ClientMessage = { type: "action"; action: GameAction; id?: string } | { type: "sync" } | BotChatRequest;
export type ServerMessage = { type: "state"; state: GameState; ackId?: string; botChat?: true }
  | { type: "error"; message: string; id?: string; retryable?: boolean }
  | { type: "bot_chat_reply"; entry: BotChatEntry }
  | { type: "bot_chat_error"; requestId: string; message: string };
export type ConnectionState = "connecting" | "connected" | "reconnecting" | "offline";
