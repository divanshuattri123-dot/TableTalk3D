import { colorGroupTiles, getBoard, isPurchasableTile, isStreetTile } from "../src/engine/board";
import { botCharacter } from "../src/engine/botCharacters";
import { mentionedDeeds } from "./botDeeds";
import type { GameState, Player } from "../src/engine/types";
import {
  BOT_CHAT_CONTEXT_TURNS,
  BOT_QUESTION_LIMIT,
  BOT_REPLY_LIMIT,
  botChatLanguage,
  botChatTone,
  hindiText,
  hinglishHindiCue,
} from "../src/network/protocol";
import type { BotChatLanguage, BotChatRequest, BotChatTone, BotChatTurn } from "../src/network/protocol";

export const BOT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const REPLY_TOKENS = 115;
const SAFE_SPEAKER_LABEL = /^(?:Player [1-6]|Seat [1-6])(?: \([A-Za-z]+\))?$/;

interface ChatMessage { role: "system" | "user" | "assistant"; content: string }
interface BotChatModel {
  run(model: typeof BOT_MODEL, input: {
    messages: ChatMessage[]; max_tokens: number; temperature: number; chat_template_kwargs: { enable_thinking: false };
  }): Promise<unknown>;
}

function cleanText(input: unknown, limit: number) {
  return typeof input === "string" ? [...input.replace(/\p{Cc}/gu, " ").trim()].slice(0, limit).join("") : "";
}

function cleanSpeakerLabel(input: unknown): string | undefined {
  if (typeof input !== "string") return undefined;
  const trimmed = input.trim();
  return SAFE_SPEAKER_LABEL.test(trimmed) ? trimmed : undefined;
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
    if (reply && (question || turn?.speaker === "another" || turn?.speaker === "you" || turn?.question === "")) {
      const speakerLabel = cleanSpeakerLabel(turn?.speakerLabel);
      if (question) {
        history.push({
          question,
          reply,
          speaker: turn.speaker === "you" || turn.speaker === "another" ? turn.speaker : undefined,
          ...(speakerLabel ? { speakerLabel } : {}),
        });
      } else {
        // Keep recent bot table commentary (e.g. a counteroffer remark) so verbal follow-ups have context.
        history.push({
          question: "[On the board just now]",
          reply,
          speaker: "you",
        });
      }
    }
  }
  return { type: "bot_chat", requestId: value.requestId, botId: value.botId, text, history, language: botChatLanguage(value.language) };
}

function tableContext(state: GameState, bot: Player, request: BotChatRequest, language?: BotChatLanguage) {
  const board = getBoard(state.boardSize, state.city);
  const tile = (id: number) => board[id]?.name ?? "an unknown space";
  const mention = [request.text, ...request.history.map(turn => `${turn.question} ${turn.reply}`)].join(" ");
  const availableDeeds = board.filter(isPurchasableTile);
  const namedDeeds = mentionedDeeds(board, mention)
    .slice(0, 4).map(place => ({
      name: place.name,
      price: place.price,
      kind: place.kind,
      mortgaged: state.properties[place.position]?.mortgaged === true,
      houses: state.properties[place.position]?.houses ?? 0,
      owner: state.properties[place.position]?.ownerId === bot.id
        ? "you"
        : state.properties[place.position]?.ownerId ? "another player" : "bank"
    }));
  const deeds = Object.entries(state.properties).flatMap(([position, deed]) => deed.ownerId === bot.id
    ? [tile(Number(position)) + (deed.mortgaged ? " (mortgaged)" : deed.houses === 5 ? " (hotel)" : deed.houses ? ` (${deed.houses}h)` : "")]
    : []).slice(0, 10);

  // Public board set progress so bots can defend deals with real reasons (completing/blocking colour sets).
  const groups = new Set(board.filter(isStreetTile).map(t => t.group));
  const completedSets: string[] = [];
  const nearSets: string[] = [];
  for (const group of groups) {
    const members = colorGroupTiles(group, state.boardSize);
    const owned = members.filter(m => state.properties[m.position]?.ownerId === bot.id).length;
    if (owned === members.length && members.length > 0) completedSets.push(group);
    else if (owned >= members.length - 1 && owned > 0) nearSets.push(group);
  }

  const trade = state.pendingTrade;
  const yourTrade = trade && (trade.toPlayerId === bot.id || trade.fromPlayerId === bot.id)
    ? {
        botIsProposer: trade.fromPlayerId === bot.id,
        proposerOffers: { cash: trade.offeredCash, deeds: trade.offeredPropertyIds.map(tile) },
        proposerRequests: { cash: trade.requestedCash, deeds: trade.requestedPropertyIds.map(tile) }
      }
    : undefined;
  const lastRoll = state.lastRoll
    ? { dice: state.lastRoll.dice, total: state.lastRoll.dice[0] + state.lastRoll.dice[1], doubles: state.lastRoll.dice[0] === state.lastRoll.dice[1], byBot: state.lastRoll.playerId === bot.id }
    : undefined;
  return {
    mode: state.mode ?? "expanding",
    phase: state.phase,
    edition: state.rulesEdition,
    currency: "Indian rupees (₹)",
    botStyle: bot.botLevel === "pro" ? "sharp and competitive" : "friendly and playful",
    position: tile(bot.position),
    botsDeeds: deeds,
    completedSets: completedSets.length ? completedSets : undefined,
    nearSets: nearSets.length ? nearSets : undefined,
    botsTurn: state.activePlayerId === bot.id,
    inJail: bot.inJail,
    lastRoll,
    namedDeeds,
    // Voice transcription can produce a Devanagari property name even though the game board uses Latin letters.
    deedIndex: language === "hi-IN" && !namedDeeds.length
      ? availableDeeds.map(place => [place.name, place.price]) : undefined,
    mayor: state.mayor?.mayorId === bot.id,
    wanted: state.gangster?.wanted?.playerId === bot.id,
    currentAuction: state.auction ? { deed: tile(state.auction.propertyId), highestBid: state.auction.currentBid } : undefined,
    yourTrade
  };
}

function finishSpokenReply(reply: string, cutOff: boolean) {
  const ends = [...reply.matchAll(/[.!?।॥…]+["'”’)]*(?=\s|$)/gu)]
    .map(match => match.index + match[0].length).filter(end => end > 12);
  if (ends.length) {
    const end = ends[1] && ends[1] < 190 ? ends[1] : ends[0];
    return reply.slice(0, end).trim();
  }
  return cutOff ? "" : reply;
}

export async function generateBotReply(
  ai: BotChatModel, state: GameState, bot: Player, request: BotChatRequest
): Promise<{ reply: string; tone?: BotChatTone }> {
  const language = request.language ?? (hinglishHindiCue(request.text) ? "hi-IN" : undefined);
  const asksOnlyPrice = /\b(?:price|cost)\b|कीमत|क़ीमत|दाम|प्राइस/u.test(request.text.toLowerCase())
    && !/\b(?:rent|trade|offer|bid|auction|sell|counter|final)\b|किराया|बोली|सौदा|नीलामी|बेच|ऑफ़र|फाइनल|आखिरी/u.test(request.text.toLowerCase());
  if (asksOnlyPrice) {
    const board = getBoard(state.boardSize, state.city);
    const current = mentionedDeeds(board, request.text);
    const candidates = current.length ? current : mentionedDeeds(board, request.history.at(-1)?.question ?? "");
    if (candidates.length === 1) {
      const deed = candidates[0]!;
      const price = new Intl.NumberFormat("en-IN").format(deed.price);
      return { reply: language === "hi-IN" ? `उसकी कीमत ${price} रुपये है।` : `${deed.name} is listed at ${price} rupees.`, tone: "calm" };
    }
  }

  const languageInstruction = language === "hi-IN"
    ? "Reply in fluent, natural conversational Hindi written in Devanagari (with natural everyday Hinglish words in Devanagari like डील, ऑफ़र, रेंट, बोर्ड, चांस when they flow naturally). Use casual तुम. Enjoy playful all-ages wordplay around बोली (bid / speech), दाम (price / mettle), चाल (board move / sly trick), and किस्मत (dice luck / fate) when it fits the banter. Avoid stiff textbook Hindi. Write prices cleanly (e.g. 250 रुपये or ढाई सौ रुपये) and match spoken Hindi property names against the deed index."
    : language === "en-IN"
      ? "Reply in crisp, lively conversational Indian-table English with natural spoken rhythm (light Hinglish exclamations like 'Arre' or 'yaar' are welcome sparingly if they fit the moment)."
      : "Match the player's language. If they speak Hindi or Hinglish (even in Latin letters), reply in fluent Devanagari Hindi with natural Hinglish flow and playful wordplay around बोली, दाम, चाल, and किस्मत. Otherwise reply in fluent conversational English.";

  const character = botCharacter(bot.id);
  const instructions = [
    "You are an AI player talking aloud on a live voice channel at a friendly, all-ages TableTalk3D property board-game table. Speak like a fun, quick-witted human friend — natural spoken rhythm, 1 or 2 crisp complete sentences, at most 28 words. Never sound robotic or repeat yourself.",
    `Your name is ${character.name}. Your voice and personality: ${character.delivery}. ${character.banterStyle} Let your personality shine right away without introducing yourself unless asked.`,
    "React differently to different board moments: tease cheeky bids, marvel or groan at lucky rolls, and push back firmly on bad deals with ONE real board reason (such as protecting a colour set, rent exposure, auction value, or cash cushion) plus a crisp counterpoint or counter-idea.",
    languageInstruction,
    "Start with EXACTLY one voice tag matching your real mood: [calm], [playful], [firm], [pleased], [disappointed], or [surprised]. Use [firm] whenever you push back on a low offer or disagree; use [playful] for teasing or jokes; never default every reply to [playful]. After the tag, write only spoken words — zero stage directions or asterisks.",
    "Remember WHO said what in the conversation history. When a prior turn says another player (or a specific seat like Player 2) said something, never mix up who made which offer or comment. Follow multi-turn negotiations naturally even when the player doesn't repeat your name or the property name.",
    "Use the current table facts accurately and use rupees (₹) for money. Refer to live trade terms only if you are in that trade; never imply a spoken deal is already locked in. You cannot execute moves, change cash, or read hidden balances. Keep banter warm and all-ages — zero profanity, personal attacks, or unsafe content.",
    "Current table facts: " + JSON.stringify(tableContext(state, bot, request, language))
  ].join("\n");

  const messages: ChatMessage[] = [{ role: "system", content: instructions }];
  for (const turn of request.history) {
    const content = turn.speaker === "another"
      ? `${turn.speakerLabel ?? "Another player at the table"} said: ${turn.question}`
      : turn.question;
    messages.push(
      { role: "user", content },
      { role: "assistant", content: turn.reply }
    );
  }
  messages.push({ role: "user", content: request.text });

  const result = await ai.run(BOT_MODEL, {
    messages,
    max_tokens: language === "hi-IN" ? 165 : REPLY_TOKENS,
    temperature: 0.72,
    chat_template_kwargs: { enable_thinking: false }
  });
  const completion = result && typeof result === "object"
    ? result as { choices?: { message?: { content?: unknown }; finish_reason?: string }[]; response?: unknown }
    : undefined;
  const choice = completion?.choices?.[0];
  const text = cleanText(choice?.message?.content, BOT_REPLY_LIMIT) || cleanText(completion?.response, BOT_REPLY_LIMIT);
  const tag = /^\[([a-z]+)\]\s*/i.exec(text);
  const tone = botChatTone(tag?.[1]?.toLowerCase());
  const line = tag ? text.slice(tag[0].length) : text;
  const reply = finishSpokenReply(line, choice?.finish_reason === "length");
  if (!reply) throw new Error("No complete bot reply");
  return { reply, tone };
}
