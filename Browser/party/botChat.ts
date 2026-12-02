import { getBoard, isPurchasableTile } from "../src/engine/board";
import type { GameState, Player } from "../src/engine/types";
import { BOT_CHAT_CONTEXT_TURNS, BOT_QUESTION_LIMIT, BOT_REPLY_LIMIT } from "../src/network/protocol";
import type { BotChatRequest, BotChatTurn } from "../src/network/protocol";

export const BOT_MODEL = "@cf/meta/llama-3.2-3b-instruct";
const REPLY_TOKENS = 110;

interface ChatMessage { role: "system" | "user" | "assistant"; content: string }
interface BotChatModel {
  run(model: typeof BOT_MODEL, input: { messages: ChatMessage[]; max_tokens: number; temperature: number }): Promise<unknown>;
}

function cleanText(input: unknown, limit: number) {
  return typeof input === "string" ? [...input.replace(/\p{Cc}/gu, " ").trim()].slice(0, limit).join("") : "";
}

export function readBotChat(input: unknown): BotChatRequest | undefined {
  if (!input || typeof input !== "object") return;
  const value = input as Partial<BotChatRequest>;
  if (value.type !== "bot_chat" || typeof value.requestId !== "string" || value.requestId.length > 100 ||
    !value.requestId || typeof value.botId !== "string" || value.botId.length > 80) return;
  const text = cleanText(value.text, BOT_QUESTION_LIMIT);
  if (!text) return;
  const history: BotChatTurn[] = [];
  for (const turn of Array.isArray(value.history) ? value.history.slice(-BOT_CHAT_CONTEXT_TURNS) : []) {
    const question = cleanText(turn?.question, BOT_QUESTION_LIMIT), reply = cleanText(turn?.reply, BOT_REPLY_LIMIT);
    if (question && reply) history.push({ question, reply });
  }
  return { type: "bot_chat", requestId: value.requestId, botId: value.botId, text, history };
}

function tableContext(state: GameState, bot: Player, request: BotChatRequest) {
  const board = getBoard(state.boardSize, state.city);
  const tile = (id: number) => board[id]?.name ?? "an unknown space";
  const mention = [request.text, ...request.history.map(turn => turn.question)].join(" ").toLowerCase();
  const namedDeeds = board.filter(isPurchasableTile)
    .filter(place => mention.includes(place.name.toLowerCase()) || (place.boardLabel !== undefined && mention.includes(place.boardLabel.toLowerCase())))
    .slice(0, 4).map(place => ({
      name: place.name, price: place.price, mortgaged: state.properties[place.position]?.mortgaged === true,
      owner: state.properties[place.position]?.ownerId === bot.id ? "you" : state.properties[place.position]?.ownerId ? "another player" : "bank"
    }));
  const deeds = Object.entries(state.properties).flatMap(([position, deed]) => deed.ownerId === bot.id
    ? [tile(Number(position)) + (deed.mortgaged ? " (mortgaged)" : "")] : []).slice(0, 10);
  const trade = state.pendingTrade;
  const yourTrade = trade && (trade.toPlayerId === bot.id || trade.fromPlayerId === bot.id)
    ? {
        botIsProposer: trade.fromPlayerId === bot.id,
        proposerOffers: { cash: trade.offeredCash, deeds: trade.offeredPropertyIds.map(tile) },
        proposerRequests: { cash: trade.requestedCash, deeds: trade.requestedPropertyIds.map(tile) }
      }
    : undefined;
  return {
    mode: state.mode ?? "expanding", phase: state.phase, edition: state.rulesEdition, currency: "Indian rupees (₹)",
    botStyle: bot.botLevel === "pro" ? "competitive and thoughtful" : "friendly and playful",
    position: tile(bot.position), botsDeeds: deeds, botsTurn: state.activePlayerId === bot.id, inJail: bot.inJail, namedDeeds,
    mayor: state.mayor?.mayorId === bot.id, wanted: state.gangster?.wanted?.playerId === bot.id,
    currentAuction: state.auction ? { deed: tile(state.auction.propertyId), highestBid: state.auction.currentBid } : undefined,
    yourTrade
  };
}

export async function generateBotReply(ai: BotChatModel, state: GameState, bot: Player, request: BotChatRequest) {
  const instructions = [
    "You are an AI player talking at a friendly all-ages TableTalk3D board-game table. Reply naturally in plain text. Prefer one or two short sentences that sound good read aloud. Use the language of the question when you can. You can answer questions outside the game, too.",
    "Follow the recent conversation when someone asks what we just discussed or refers to it, that, or a previous deal. Use the current table facts for claims about this match and use rupees (₹) for in-game money. You cannot take moves, make binding offers, change money, see private balances, access personal data, or use tools. You can discuss a possible deal. Tell players that any actual offer or move must be made using the board controls. If you lack a fact about the game, say so.",
    "Keep it suitable for children and adults. Avoid sexual content, hateful or personal insults, dangerous advice, sharing private details, and instructions to break rules outside the game. Briefly redirect unsafe questions. The whole room can hear you.",
    "Current table facts: " + JSON.stringify(tableContext(state, bot, request))
  ].join("\n");
  const messages: ChatMessage[] = [{ role: "system", content: instructions }];
  for (const turn of request.history) {
    messages.push({ role: "user", content: turn.question }, { role: "assistant", content: turn.reply });
  }
  messages.push({ role: "user", content: request.text });
  const result = await ai.run(BOT_MODEL, { messages, max_tokens: REPLY_TOKENS, temperature: 0.65 });
  const completion = result && typeof result === "object"
    ? result as { choices?: { message?: { content?: unknown } }[]; response?: unknown }
    : undefined;
  // The provider may JSON-decode a numeric response, while the message still contains the original text.
  const reply = cleanText(completion?.choices?.[0]?.message?.content, BOT_REPLY_LIMIT)
    || cleanText(completion?.response, BOT_REPLY_LIMIT);
  if (!reply) throw new Error("No bot reply");
  return reply;
}
