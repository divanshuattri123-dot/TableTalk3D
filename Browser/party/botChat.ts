import { colorGroupTiles, getBoard, isPurchasableTile, isStreetTile } from "../src/engine/board";
import { botCharacter } from "../src/engine/botCharacters";
import { mentionedDeeds } from "./botDeeds";
import { factualBotReply } from "./botFacts";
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
const REPLY_TOKENS = 68;
const SAFE_SPEAKER_LABEL = /^(?:Player [1-6]|Seat [1-6])(?: \([A-Za-z]+\))?$/;

const BARE_GREETING = /^(?:(?:hey|hi|hello|helo|halo|yo|namaste|namaskar|हेलो|नमस्ते|हाय|अरे)[\s,!?।.]*(?:mira|meera|myra|meira|arjun|arjan|tara|taara|terra|kabir|zoya|dev|मीरा|मिरा|अर्जुन|तारा|टारा)?[\s,!?।.]*)$/u;

const FAST_GREETINGS: Record<string, ReadonlyArray<{ en: string; hi: string; tone: BotChatTone }>> = {
  "ai-1": [
    { en: "Hey! Ready for a fun game, or are you already eyeing my streets?", hi: "अरे हेलो! बढ़िया खेल के लिए तैयार हो, या अभी से मेरी ज़मीन पर नज़र है?", tone: "pleased" },
    { en: "Hello again! Come on, roll the dice — let's see what luck brings tonight.", hi: "अरे फिर से हेलो? चलो पासे फेंको, देखते हैं आज किस्मत किसका साथ देती है!", tone: "playful" },
  ],
  "ai-2": [
    { en: "Hey. Grab your seat before the bank starts charging entry rent.", hi: "नमस्ते। बैठो यार, इससे पहले कि बैंक यहाँ बैठने का भी किराया मांग ले।", tone: "deadpan" },
    { en: "Hi again. All warmed up, or just stalling before my next rent bill?", hi: "अरे फिर से हेलो? खेल शुरू करें, या मेरे अगले किराये से बच रहे हो?", tone: "deadpan" },
  ],
  "ai-3": [
    { en: "Heyyy! Hope your wallet's ready, because I'm bidding on everything tonight!", hi: "अरे हेलो! जेब संभाल लो, आज तो हर बोली मैं ही उठाने वाली हूँ!", tone: "excited" },
    { en: "Double hello? Somebody's nervous about my next move already!", hi: "दो बार हेलो? लगता है मेरी अगली चाल से अभी से डर गए!", tone: "playful" },
  ],
};

interface ChatMessage { role: "system" | "user" | "assistant"; content: string }
interface BotChatModel {
  run(model: typeof BOT_MODEL, input: {
    messages: ChatMessage[]; max_tokens: number; temperature: number; stream?: boolean; chat_template_kwargs: { enable_thinking: false };
  }): Promise<unknown>;
}

function isReadableStream(value: unknown): value is ReadableStream<Uint8Array> {
  return Boolean(value && typeof value === "object" && "getReader" in value && typeof (value as ReadableStream).getReader === "function");
}

const MODEL_TIMEOUT_MS = 8_000;

function withVoiceDeadline<T>(work: Promise<T>): Promise<T> {
  const signal = AbortSignal.timeout(MODEL_TIMEOUT_MS);
  let onTimeout = () => {};
  const deadline = new Promise<never>((_, reject) => {
    onTimeout = () => reject(new Error("The voice model timed out."));
    signal.addEventListener("abort", onTimeout, { once: true });
  });
  return Promise.race([work, deadline]).finally(() => signal.removeEventListener("abort", onTimeout));
}

async function readStreamedReply(stream: ReadableStream<Uint8Array>): Promise<{ text: string; cutOff: boolean }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let rest = "", raw = "";
  let cutOff = false, stoppedEarly = false;
  function addLine(line: string) {
    const text = line.trim();
    if (!text.startsWith("data:")) return;
    const payload = text.slice(5).trim();
    if (payload === "[DONE]") return;
    try {
      const parsed = JSON.parse(payload) as {
        choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
        response?: string;
      };
      const choice = parsed.choices?.[0];
      if (choice?.finish_reason === "length") cutOff = true;
      raw += choice?.delta?.content ?? parsed.response ?? "";
      const noTag = raw.replace(/^\[[a-z]+\]\s*/i, "");
      if (noTag.length >= 32 && /[.!?।॥]["'”’)]*\s*$/u.test(noTag)) stoppedEarly = true;
    } catch {
      // Workers AI can include keepalive lines that aren't model output.
    }
  }
  try {
    while (!stoppedEarly) {
      const { done, value } = await withVoiceDeadline(reader.read());
      rest += decoder.decode(value, { stream: !done });
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        addLine(line);
        if (stoppedEarly) break;
      }
      if (done) {
        if (!stoppedEarly && rest) addLine(rest);
        break;
      }
    }
  } finally {
    // Cancellation must not delay a complete reply while the upstream generation winds down.
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return { text: cleanText(raw, BOT_REPLY_LIMIT), cutOff: cutOff && !stoppedEarly };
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
    namedDeeds: namedDeeds.length ? namedDeeds : undefined,
    deedIndex: language === "hi-IN" && !namedDeeds.length && /कीमत|क़ीमत|दाम|प्राइस|कितन/u.test(request.text)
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

  // Instant fast-path for simple greetings ("Hello", "Hi Tara", "नमस्ते") so the table responds immediately (<20ms server).
  const normalizedGreeting = request.text.normalize("NFC").trim().toLowerCase();
  if (BARE_GREETING.test(normalizedGreeting)) {
    const pool = FAST_GREETINGS[bot.id] ?? FAST_GREETINGS["ai-1"]!;
    const pick = pool[request.history.length % pool.length]!;
    return { reply: language === "hi-IN" ? pick.hi : pick.en, tone: pick.tone };
  }

  const factual = factualBotReply(state, request.text, language, request.history.at(-1)?.question);
  if (factual !== undefined) return { reply: factual, tone: "calm" };

  const languageInstruction = language === "hi-IN"
    ? "Reply in natural friend-group Hindi/Hinglish written in Devanagari (write common words like डील, ऑफ़र, रेंट, बजट, ब्रो in Devanagari; casual तुम). Use witty puns on बोली, दाम, चाल, किस्मत or dry dark humour about fictional game-money stakes."
    : language === "en-IN"
      ? "Reply in snappy Indian-table conversational English — like a sharp friend, not an AI assistant."
      : "Match the speaker's language: if Hindi/Hinglish (even Latin letters), reply in fluent friend-group Devanagari Hindi/Hinglish with puns on बोली, दाम, चाल, किस्मत; if English, crisp Indian-table English.";

  const character = botCharacter(bot.id);
  const instinctGuide = character.name === "Mira"
    ? "Warm, observant, concedes fairly with relief, gently roasts lowballs. Prefer [pleased], [relieved], [firm], [calm], or [playful]."
    : character.name === "Arjun"
      ? "Calm, straight-faced dry humour; owns up dryly if a move he mocked beats him. Prefer [deadpan] or [calm]."
      : character.name === "Tara"
        ? "Lively, quick comebacks; calls out offer drops immediately and wraps arguments crisply. Prefer [playful], [excited], [frustrated], [surprised], or [firm]."
        : character.banterStyle;

  const instructions = [
    `Your name is ${character.name}, an AI character who speaks like a friend at the TableTalk3D table. Reply in ONE tight punchy spoken sentence (max 18 words). ${instinctGuide}`,
    "Track offers & speakers closely. Only call a price an offer or an offer drop if this speaker actually proposed it in this deal. A printed price or rent is a fact, never an offer. If you do not own the deed, you can discuss a hypothetical price but cannot sell it. Keep all roasting & dry dark humour strictly about fictional game stakes (all-ages, never repeat a joke).",
    languageInstruction,
    "Start with ONE tag: [calm], [playful], [firm], [deadpan], [excited], [relieved], [frustrated], [pleased], [disappointed], or [surprised]. Spoken words only after the tag. Use confirmed facts & ₹. When a missing fact would change your answer, ask or say what you know. Spoken offers are discussion and never move money or pieces.",
    "Table: " + JSON.stringify(tableContext(state, bot, request, language, story))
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

  const result = await withVoiceDeadline(ai.run(BOT_MODEL, {
    messages,
    max_tokens: language === "hi-IN" ? 95 : REPLY_TOKENS,
    temperature: 0.78,
    stream: true,
    chat_template_kwargs: { enable_thinking: false }
  }));
  let text = "";
  let cutOff = false;
  if (isReadableStream(result)) {
    const streamed = await readStreamedReply(result);
    text = streamed.text;
    cutOff = streamed.cutOff;
  } else {
    const completion = result && typeof result === "object"
      ? result as { choices?: { message?: { content?: unknown }; finish_reason?: string }[]; response?: unknown }
      : undefined;
    const choice = completion?.choices?.[0];
    text = cleanText(choice?.message?.content, BOT_REPLY_LIMIT) || cleanText(completion?.response, BOT_REPLY_LIMIT);
    cutOff = choice?.finish_reason === "length";
  }
  const tag = /^\[([a-z]+)\]\s*/i.exec(text);
  const tone = botChatTone(tag?.[1]?.toLowerCase());
  const line = tag ? text.slice(tag[0].length) : text;
  const reply = finishSpokenReply(line, cutOff);
  if (!reply) throw new Error("No complete bot reply");
  return { reply, tone };
}
