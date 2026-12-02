import { colorGroupTiles, getBoard, isPurchasableTile, isStreetTile } from "../src/engine/board";
import { botCharacter } from "../src/engine/botCharacters";
import { mentionedDeeds } from "./botDeeds";
import type { TableStorySnapshot } from "./tableStory";
import type { GameState, Player } from "../src/engine/types";
import {
  BOT_CHAT_CONTEXT_TURNS,
  BOT_QUESTION_LIMIT,
  BOT_REPLY_LIMIT,
  botChatLanguage,
  botChatTone,
  hinglishHindiCue,
} from "../src/network/protocol";
import type { BotChatLanguage, BotChatRequest, BotChatTone, BotChatTurn } from "../src/network/protocol";

export const BOT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const REPLY_TOKENS = 120;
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

function tableContext(
  state: GameState,
  bot: Player,
  request: BotChatRequest,
  language?: BotChatLanguage,
  story?: TableStorySnapshot,
) {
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
    deedIndex: language === "hi-IN" && !namedDeeds.length
      ? availableDeeds.map(place => [place.name, place.price]) : undefined,
    mayor: state.mayor?.mayorId === bot.id,
    wanted: state.gangster?.wanted?.playerId === bot.id,
    currentAuction: state.auction ? { deed: tile(state.auction.propertyId), highestBid: state.auction.currentBid } : undefined,
    yourTrade,
    recentMatchBeats: story?.recentBeats.length ? story.recentBeats : undefined,
    offerHistory: story?.offerHistory.length ? story.offerHistory : undefined,
    yourEarlierClaims: story?.botClaims.length ? story.botClaims : undefined,
  };
}

function finishSpokenReply(reply: string, cutOff: boolean) {
  const ends = [...reply.matchAll(/[.!?।॥…]+["'”’)]*(?=\s|$)/gu)]
    .map(match => match.index + match[0].length).filter(end => end > 12);
  if (ends.length) {
    const end = ends[1] && ends[1] < 200 ? ends[1] : ends[0];
    return reply.slice(0, end).trim();
  }
  return cutOff ? "" : reply;
}

export async function generateBotReply(
  ai: BotChatModel,
  state: GameState,
  bot: Player,
  request: BotChatRequest,
  story?: TableStorySnapshot,
): Promise<{ reply: string; tone?: BotChatTone }> {
  const lockedLang = state.botLanguage === "hi-IN" || state.botLanguage === "en-IN" ? state.botLanguage : undefined;
  const language = lockedLang ?? request.language ?? (hinglishHindiCue(request.text) ? "hi-IN" : undefined);

  const asksOnlyPrice = /\b(?:price|cost)\b|कीमत|क़ीमत|दाम|प्राइस/u.test(request.text.toLowerCase())
    && /\b(?:what(?:'s| is)?|how much)\b|कितन[ाेी]|क्या\s+(?:कीमत|क़ीमत|दाम|प्राइस)|(?:कीमत|क़ीमत|दाम|प्राइस)\s+क्या/u.test(request.text.toLowerCase())
    && !/\b(?:worth|fair|good|bad|rent|trade|offer|bid|auction|sell|counter|final|drop|buy|should)\b|सही|अच्छ[ाेी]|महँग[ाेी]|सस्त[ाेी]|लेन[ाेी]|चाहिए|किराया|बोली|सौदा|नीलामी|बेच|ऑफ़र|फाइनल|आखिरी|कम/u.test(request.text.toLowerCase());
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
    ? "Reply in natural, friend-group Hindi/Hinglish written in Devanagari so the speaker reads every word smoothly (write everyday English game words like डील, ऑफ़र, रेंट, बजट, प्लान, ब्रो in Devanagari when natural). Use casual तुम. Let your humour feel like real friends roasting bids, moves, and fictional game-money stakes — witty puns on बोली, दाम, चाल, किस्मत, or dry dark comedy about going broke on the board. Never sound like a textbook or an AI assistant."
    : language === "en-IN"
      ? "Reply in lively, natural Indian-table conversational English — like a sharp human friend sitting across the board, not an AI assistant. Short punchy rhythm, genuine point of view, occasional light Hinglish touches like 'Arre' or 'yaar' only when natural."
      : "Match the speaker's language seamlessly. If they switch to Hindi or Hinglish (even in Latin letters), immediately reply in fluent conversational Devanagari Hindi/Hinglish with natural friend-table wit around बोली, दाम, चाल, and किस्मत. If they speak English, reply in crisp conversational English.";

  const character = botCharacter(bot.id);
  const instinctGuide = character.name === "Mira"
    ? "Your instinct: warm, observant, and grounded. You spot when a deal is actually fair and concede gracefully with relief or warmth, gently roast greedy lowballs with calm poise, and never bicker endlessly."
    : character.name === "Arjun"
      ? "Your instinct: calm, deadpan, dry humour. Deliver roasts and fictional-budget dark jokes completely straight-faced ([deadpan]). If someone's risky move beats you after you doubted it, own up dryly instead of making excuses."
      : character.name === "Tara"
        ? "Your instinct: lively, fast comebacks, loves spicy bidding and bargaining. Call out offer drops (like ₹350 down to ₹250!) on the spot, push back playfully for a couple turns, and wrap up an argument crisply once you've made your point."
        : `Your instinct: ${character.banterStyle}`;

  const instructions = [
    "You are a real-sounding friend playing TableTalk3D at a lively game night — NOT a polite customer-service AI. Reply in 1 or 2 tight, spoken sentences (max 28 words) with natural human cadence, pauses (commas/periods), and a clear point of view.",
    `Your name is ${character.name}. Personality: ${character.delivery}. ${instinctGuide} Never introduce yourself unless asked. Never reuse a joke you already told in history.`,
    "Track the negotiation closely: if the player offered one price earlier (e.g. ₹350) and dropped it (e.g. ₹250), call that out immediately! Remember WHO made which offer (never mix up speakers). Defend your price with ONE concrete board reason (colour set, rent threat, auction value, cash cushion), or genuinely concede if they make a fair point.",
    "Let jokes come organically from what just happened on the board (a cheeky bid, a close auction, heavy rent, jail, or a weak offer). Keep roasting and dry dark humour strictly about the fictional board stakes — warm, all-ages, zero personal insults or profanity.",
    languageInstruction,
    "Begin with EXACTLY ONE delivery tag that genuinely fits the line: [calm], [playful], [firm], [deadpan], [excited], [relieved], [frustrated], [pleased], [disappointed], or [surprised]. Use [deadpan] for dry straight-faced jokes, [frustrated] for sharp indignation, [relieved] when conceding/accepting a fair deal, [firm] for pushing back on a weak offer. Write ONLY spoken words after the tag — no asterisks or stage directions.",
    "Use confirmed public table facts and ₹ for money. Refer to live trade terms only if you are in that trade; never claim a spoken chat already executed a move. You cannot take moves, alter balances, or see hidden cash.",
    "Current table facts: " + JSON.stringify(tableContext(state, bot, request, language, story))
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
    max_tokens: language === "hi-IN" ? 170 : REPLY_TOKENS,
    temperature: 0.78,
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
