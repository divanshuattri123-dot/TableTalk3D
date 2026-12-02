import { botCharacter } from "../engine/botCharacters";
import type { BotChatLanguage } from "../network/protocol";

const HINDI_ALIASES: Record<string, string[]> = {
  Mira: ["मीरा", "मिरा", "meera", "myra", "meira"],
  Arjun: ["अर्जुन", "अर्जून", "arjan", "arjoon", "arjen"],
  Tara: ["तारा", "टारा", "taara", "terra"],
  Kabir: ["कबीर", "kabeer"],
  Zoya: ["ज़ोया", "जोया"],
  Dev: ["देव"]
};

const GREETING = /^(?:(?:hey|hi|hello|yo|okay|ok|listen|wait|arre|arey|oye|yaar|bhai|namaste|namaskar|अरे|हे|ओ|हेलो|नमस्ते|सुनो|चलो|ऐ|ओए)[\s,]*)?$/u;
const SOLO_GREETING_OR_TABLE = /^(?:hi|hey|hello|helo|halo|namaste|namaskar|good morning|good evening|good afternoon|yo|sup|what's up|how are you|anyone|anybody|हेलो|नमस्ते|हाय|अरे|सुनो|कैसे हो|कैसी हो|क्या हाल)/u;
const DESCRIPTION = /^(?:owns|owned|paid|pays|bought|bids|bid|just|already|has|had|got|wins|won|lost|went|is|was|said|told|wants|wanted|likes|refused|accepted|declined|countered|landed|rolled|ke paas|ke pas|ne|ka|ki|ko|hai|tha|thi|gaya|gayi|गई|गया|ने|के पास|का|की|को|है|थी|था|बोली थी|बोल रही|बोल रहा)(?:[\s,.?!।]|$)/u;
const QUESTION = /(?:\b(?:what|when|how|would|want|wanna|will|can|could|why|think|trade|buy|sell|take|give|deal|offer|agree|counter|bid|bidding|raise|drop|lower|accept|pass|pay|price|cost|worth|swap|kyun|kyu|kyon|kya|kaise|kitne|kitna|batao|karogi|karoge|sauda|boli|daam|becho|khareed|kharid|laga rahe|laga rahi|maan jao|kam karo|badhao)\b|क्या|कैसे|क्यों|क्यो|कितने|कितना|बताओ|करोगी|करोगे|सौदा|खरीद|बेच|बोली|लेगी|लोगे|दोगी|दोगे|लगा रहे|लगा रही|दाम|मान जाओ|कम करो|बढ़ाओ)/u;
const DIRECT_REACTION = /\b(?:come on|c'mon|seriously|no way|not fair|fair enough|give me a break|you kidding|that's wild|too much|too high|too low|tell me|joke|nice roll|lucky roll|nice try|stop|please|final offer|really|wow|bravo|ouch|steep|cheap|bluff|bluffing|chill|relax|bold|bhav mat khao|itna bhav|mazaak|mazak|arre yaar|nahi yaar|suno|seedhi baat|itni boli|aakhri daam|final karo|maan ja|kamaal|wah|chaal|kismat)\b|भाव मत खाओ|इतना भाव|मज़ाक|मजाक|अरे यार|नहीं यार|सुनो|सीधी बात|इतनी बोली|आखिरी दाम|फाइनल|फ़ाइनल|मान जा|कमाल|वाह|चालाक|किस्मत|चाल/u;

const FOLLOW_UP_DIRECT = /(?:\b(?:you|your|you're|you'll|yourself|offer|deal|price|final|counter|trade|swap|take it|shake on it|meet me|halfway|split|throw in|add|extra|too high|too much|too low|steep|cheap|fair|fine|alright|come on|c'mon|seriously|no way|really|are you kidding|why not|how about|what about|fine then|forget it|nice try|bold|bluff|bluffing|rupees|bucks|highest|lowest|last price|bottom line|tum|aap|batao|karoge|karogi|maan jao|maan ja|bolo|sauda|daam|boli|aakhri|kam karo|badhao|zyada|jyada|mehnga|sasta|itne mein|arre yaar|nahi yaar|sachi|mazaak|mazak|kyun nahi|chal na|bilkul nahi)\b|तुम|तुम्हारा|तुम्हारे|तुम्हारी|आप|आपका|तेरा|तुझे|बताओ|करोगे|करोगी|मान जाओ|मान जा|बोलो|सौदा|ऑफ़र|दाम|बोली|आखिरी|फ़ाइनल|फाइनल|कम करो|बढ़ाओ|ज़्यादा|ज्यादा|महंगा|महँगा|सस्ता|इतने में|रुपये|रुपए|डील|अरे यार|नहीं यार|सच्ची|मज़ाक|मजाक|क्यों नहीं|चल ना|बिल्कुल नहीं)/u;
const FOLLOW_UP_NUMBER = /\b(?:[1-9]\d{1,3})\b/;
const NON_FOLLOW_UP_SIDECHAT = /\b(?:pass me|my phone|battery|charger|dinner|lunch|water|wifi|bathroom|brb|be right back|whose turn|who's up|mute|volume|can you hear me)\b|पानी देना|खाना|चार्जर|बैटरी|किसकी बारी/u;
// Chrome Indian-English ASR frequently transcribes "Hello Tara" as "hello Tera".
// Only match "tera" when preceded by an English greeting so Hindi possessive "tera paisa" is never misrouted.
const GREETING_TERA_ASR = /^(?:hello|hey|hi)\s+tera(?=$|[\s,.?!:])/u;
const FOLLOW_UP_PRONOUNS = /\b(?:you|your|you're|you'll|yourself|tum|aap)\b|तुम्हारा|तुम्हारे|तुम्हारी|तुम|आपका|आप|तेरा|तुझे/gu;

export const FOLLOW_UP_WINDOW_MS = 32_000;

export interface ActiveVoiceExchange {
  botId: string;
  updatedAt: number;
  language?: BotChatLanguage;
}

export interface VoiceTargetMatch {
  botId: string;
  isFollowUp: boolean;
}

export interface VoiceResolveOptions {
  soloWithBots?: boolean;
  preferredBotId?: string;
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function allBotAliases(bots: readonly { id: string }[]) {
  return bots.flatMap(bot => {
    const { name } = botCharacter(bot.id);
    return [name.toLowerCase(), ...(HINDI_ALIASES[name] ?? [])].map(alias => ({ botId: bot.id, alias }));
  });
}

function mentionsAnyAlias(spoken: string, aliases: readonly { botId: string; alias: string }[]) {
  return aliases.some(({ alias }) => new RegExp(`(?<![\\p{L}\\p{M}])${escapeRegExp(alias)}(?![\\p{L}\\p{M}])`, "u").test(spoken));
}

function addressesHumanPlayer(spoken: string, humanNames: readonly string[]) {
  for (const raw of humanNames) {
    const first = raw.normalize("NFC").trim().toLowerCase().split(/\s+/)[0];
    if (!first || first.length < 2) continue;
    const pattern = new RegExp(`(?<![\\p{L}\\p{M}])${escapeRegExp(first)}(?![\\p{L}\\p{M}])`, "u");
    if (pattern.test(spoken)) return true;
  }
  return false;
}

export function addressedBot(text: string, bots: readonly { id: string }[]) {
  const spoken = text.normalize("NFC").trim().toLowerCase();
  for (const bot of bots) {
    const { name } = botCharacter(bot.id);
    if (name === "Tara") {
      const greeting = spoken.match(GREETING_TERA_ASR);
      if (greeting) {
        const after = spoken.slice(greeting[0].length).trim();
        const words = after.replace(/^[\p{P}\s]+/u, "");
        if (!words || (!DESCRIPTION.test(words) && (QUESTION.test(words) || DIRECT_REACTION.test(words)))) return bot.id;
      }
    }
    for (const alias of [name.toLowerCase(), ...(HINDI_ALIASES[name] ?? [])]) {
      const pattern = new RegExp(`(?<![\\p{L}\\p{M}])${escapeRegExp(alias)}(?![\\p{L}\\p{M}])`, "u");
      const match = pattern.exec(spoken);
      if (!match) continue;
      const before = spoken.slice(0, match.index).trim();
      const after = spoken.slice(match.index + alias.length).trim();
      const words = after.replace(/^[\p{P}\s]+/u, "");
      if (GREETING.test(before) && (/^[,:!?]/u.test(after) || !words ||
          (!DESCRIPTION.test(words) && (QUESTION.test(words) || DIRECT_REACTION.test(words))))) return bot.id;
      const directQuestion = QUESTION.test(before) && /\b(?:you|your)\b|तुम|आप/u.test(before)
        && !/\b(?:with|to|for|from|about)$/u.test(before);
      if (/^[?!।.]*$/u.test(after) && (before.endsWith(",") || directQuestion)) return bot.id;
    }
  }
}

export function resolveVoiceTarget(
  text: string,
  bots: readonly { id: string }[],
  activeExchange?: ActiveVoiceExchange,
  humanNames: readonly string[] = [],
  now = Date.now(),
  options: VoiceResolveOptions = {},
): VoiceTargetMatch | undefined {
  const spoken = text.normalize("NFC").trim().toLowerCase();
  if (!spoken || !bots.length) return undefined;

  const direct = addressedBot(text, bots);
  if (direct) return { botId: direct, isFollowUp: false };

  // If ANY bot name was mentioned in third person (e.g. "Tara owns that property"), never treat it as a follow-up!
  const aliases = allBotAliases(bots);
  if (mentionsAnyAlias(spoken, aliases)) return undefined;

  const activeValid = activeExchange
    && now - activeExchange.updatedAt <= FOLLOW_UP_WINDOW_MS
    && bots.some(bot => bot.id === activeExchange.botId);

  // If the speaker addressed another human friend at the table or made unrelated side-chatter, stay quiet.
  if (addressesHumanPlayer(spoken, humanNames)) return undefined;
  if (NON_FOLLOW_UP_SIDECHAT.test(spoken)) return undefined;

  if (activeValid && activeExchange) {
    const wordCount = spoken.split(/\s+/).filter(Boolean).length;
    // A generic second-person pronoun does not identify the bot in a room with friends.
    const followUpWords = humanNames.length ? spoken.replace(FOLLOW_UP_PRONOUNS, " ") : spoken;
    if (wordCount >= 2 && (
      FOLLOW_UP_DIRECT.test(followUpWords)
      || (FOLLOW_UP_NUMBER.test(spoken) && /\b(?:final|max|last|best|give|pay|take|deal|offer|for|only|just|make it|how about)\b|आखिरी|फ़ाइनल|फाइनल|दूँगा|दूँगी|लोगे|लेगी|मान|रुपये|में/u.test(spoken))
    )) {
      return { botId: activeExchange.botId, isFollowUp: true };
    }
  }

  // When playing solo against AI bots (no other humans in the room), a greeting or direct table remark
  // without naming a specific bot ("Hello", "Hi", "Wanna trade?", "Nice roll") should get a response!
  if (options.soloWithBots && humanNames.length === 0) {
    if (SOLO_GREETING_OR_TABLE.test(spoken) || QUESTION.test(spoken) || DIRECT_REACTION.test(spoken) || FOLLOW_UP_DIRECT.test(spoken)) {
      const targetId = (activeValid && activeExchange?.botId)
        || (options.preferredBotId && bots.some(bot => bot.id === options.preferredBotId) ? options.preferredBotId : undefined)
        || bots[0]!.id;
      return { botId: targetId, isFollowUp: Boolean(activeValid && targetId === activeExchange?.botId) };
    }
  }

  return undefined;
}

function normalizeForEcho(text: string) {
  return text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

export function isLikelyBotEcho(spoken: string, recentBotReplies: readonly string[]): boolean {
  const normSpoken = normalizeForEcho(spoken);
  if (!normSpoken) return false;
  const spokenWords = normSpoken.split(" ").filter(word => word.length > 1);
  if (!spokenWords.length) return false;

  for (const reply of recentBotReplies) {
    const normReply = normalizeForEcho(reply);
    if (!normReply) continue;
    if (` ${normReply} `.includes(` ${normSpoken} `) || (normSpoken.length >= 12 && ` ${normSpoken} `.includes(` ${normReply} `))) {
      return true;
    }
    const replySet = new Set(normReply.split(" ").filter(word => word.length > 1));
    let overlap = 0;
    for (const word of spokenWords) {
      if (replySet.has(word)) overlap += 1;
    }
    if (spokenWords.length >= 3 && overlap / spokenWords.length >= 0.6) return true;
  }
  return false;
}
