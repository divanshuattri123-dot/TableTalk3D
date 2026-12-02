import { getBoard, isPurchasableTile } from "../src/engine/board";
import { botCharacter } from "../src/engine/botCharacters";
import { mentionedDeeds } from "./botDeeds";
import type { GameState, Player } from "../src/engine/types";
import { BOT_CHAT_CONTEXT_TURNS, BOT_QUESTION_LIMIT, BOT_REPLY_LIMIT, botChatLanguage, botChatTone, hindiText } from "../src/network/protocol";
import type { BotChatLanguage, BotChatRequest, BotChatTone, BotChatTurn } from "../src/network/protocol";

export const BOT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const REPLY_TOKENS = 110;

interface ChatMessage { role: "system" | "user" | "assistant"; content: string }
interface BotChatModel {
  run(model: typeof BOT_MODEL, input: {
    messages: ChatMessage[]; max_tokens: number; temperature: number; chat_template_kwargs: { enable_thinking: false };
  }): Promise<unknown>;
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
    if (question && reply) history.push({
      question, reply, speaker: turn.speaker === "you" || turn.speaker === "another" ? turn.speaker : undefined
    });
  }
  return { type: "bot_chat", requestId: value.requestId, botId: value.botId, text, history, language: botChatLanguage(value.language) };
}

function tableContext(state: GameState, bot: Player, request: BotChatRequest, language?: BotChatLanguage) {
  const board = getBoard(state.boardSize, state.city);
  const tile = (id: number) => board[id]?.name ?? "an unknown space";
  const mention = [request.text, ...request.history.map(turn => turn.question)].join(" ");
  const availableDeeds = board.filter(isPurchasableTile);
  const namedDeeds = mentionedDeeds(board, mention)
    .slice(0, 4).map(place => ({
      name: place.name, price: place.price, kind: place.kind, mortgaged: state.properties[place.position]?.mortgaged === true,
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
    // Voice transcription can produce a Devanagari property name even though the game board uses Latin letters.
    deedIndex: language === "hi-IN" && !namedDeeds.length
      ? availableDeeds.map(place => [place.name, place.price]) : undefined,
    mayor: state.mayor?.mayorId === bot.id, wanted: state.gangster?.wanted?.playerId === bot.id,
    currentAuction: state.auction ? { deed: tile(state.auction.propertyId), highestBid: state.auction.currentBid } : undefined,
    yourTrade
  };
}

function finishSpokenReply(reply: string, cutOff: boolean) {
  const ends = [...reply.matchAll(/[.!?।॥…]+["'”’)]*(?=\s|$)/gu)]
    .map(match => match.index + match[0].length).filter(end => end > 12);
  if (ends.length) {
    const end = ends[1] && ends[1] < 180 ? ends[1] : ends[0];
    return reply.slice(0, end).trim();
  }
  return cutOff ? "" : reply;
}

export async function generateBotReply(
  ai: BotChatModel, state: GameState, bot: Player, request: BotChatRequest
): Promise<{ reply: string; tone?: BotChatTone }> {
  const language = request.language ?? (hindiText(request.text) ? "hi-IN" : undefined);
  const asksOnlyPrice = /\b(?:price|cost)\b|कीमत|क़ीमत|दाम|प्राइस/u.test(request.text.toLowerCase())
    && !/\b(?:rent|trade|offer|bid|auction|sell)\b|किराया|बोली|सौदा|नीलामी|बेच|ऑफ़र/u.test(request.text.toLowerCase());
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
    ? "Reply in fluent conversational Hindi, written in Devanagari even if the player asks in English or Roman Hindi. Use everyday बोलचाल, common Hinglish words written in Devanagari where they sound natural, and casual तुम. Use words like चाल, पैसे, बोली and सौदा. Avoid stiff words such as प्रतिद्वंद्वी or verbose explanation. Write names phonetically in Devanagari and say prices in words so they sound natural aloud. Match spoken Hindi property names against the English names in the deed index when needed."
    : language === "en-IN" ? "Reply in fluent, conversational English, even if the question is in another language." : "Use the language of the question. If it is mainly Hindi, even when written with Latin letters, reply in Devanagari Hindi so the voice can speak it naturally.";
  const character = botCharacter(bot.id);
  const instructions = [
    "You are an AI player talking at a friendly all-ages TableTalk3D board-game table. Reply as someone at the table would talk. Use one or two complete sentences in plain text, at most 28 words. Use natural pauses and stop after answering. Speak directly and vary your phrasing. For simple factual questions such as a price, answer directly and stop. Do not invent game rules, available moves, or things another player can afford. You can answer questions outside the game, too.",
    `Your name is ${character.name}. Your delivery is ${character.delivery}. Let that come through naturally without introducing yourself unless asked. Light teasing about bold bids, dice luck or board moves fits a friendly game. Keep it playful and never attack the person.`,
    languageInstruction,
    "Begin with exactly one voice tag: [calm], [playful], [firm], [pleased], [disappointed], or [surprised]. After that, write only spoken words, never stage directions. Examples of tone: [firm] I get why you want it, but that price leaves me holding the risk. [playful] बोली में दम है, दाम में अभी जान डालो।",
    "React to the last thing said before giving your opinion. In a dispute, push back briefly and give one specific reason, then offer a counterpoint or a counterproposal if it makes sense. Vary tone when the mood changes. Don't agree for politeness or reintroduce yourself. Keep light double meanings to wordplay about the board, money and luck for all ages.",
    "If recent lines are marked another player, don't attribute that person's position to the current speaker. Refer to the live trade terms only if you are in that trade. Never imply a spoken agreement is already committed.",
    "Follow the recent conversation when someone asks what we just discussed or refers to it, that, or a previous deal. Use the current table facts for claims about this match and use rupees (₹) for in-game money. Keep board locations and their type straight. Ask which location they mean if it is unclear; don't silently substitute an earlier location. You cannot take moves, make binding offers, change money, see private balances, access personal data, or use tools. You can discuss a possible deal. Bring up the board controls only if a player explicitly asks you to carry out an action. Otherwise stay in the conversation. If you lack a fact about the game, say so.",
    "Keep it suitable for children and adults. Avoid strong profanity, sexual content, hateful or personal insults, dangerous advice, sharing private details, and instructions to break rules outside the game. Briefly redirect unsafe questions. The whole room can hear you.",
    "Current table facts: " + JSON.stringify(tableContext(state, bot, request, language))
  ].join("\n");
  const messages: ChatMessage[] = [{ role: "system", content: instructions }];
  for (const turn of request.history) {
    messages.push(
      { role: "user", content: turn.speaker === "another" ? "Another player at the table said: " + turn.question : turn.question },
      { role: "assistant", content: turn.reply }
    );
  }
  messages.push({ role: "user", content: request.text });
  const result = await ai.run(BOT_MODEL, { messages, max_tokens: language === "hi-IN" ? 160 : REPLY_TOKENS, temperature: 0.66, chat_template_kwargs: { enable_thinking: false } });
  const completion = result && typeof result === "object"
    ? result as { choices?: { message?: { content?: unknown }; finish_reason?: string }[]; response?: unknown }
    : undefined;
  // The provider may JSON-decode a numeric response, while the message still contains the original text.
  const choice = completion?.choices?.[0];
  const text = cleanText(choice?.message?.content, BOT_REPLY_LIMIT) || cleanText(completion?.response, BOT_REPLY_LIMIT);
  const tag = /^\[([a-z]+)\]\s*/i.exec(text);
  const tone = botChatTone(tag?.[1]?.toLowerCase());
  const line = tag ? text.slice(tag[0].length) : text;
  const reply = finishSpokenReply(line, choice?.finish_reason === "length");
  if (!reply) throw new Error("No complete bot reply");
  return { reply, tone };
}
