import { botCharacter } from "../engine/botCharacters";

const HINDI_ALIASES: Record<string, string[]> = {
  Mira: ["मीरा", "मिरा"],
  Arjun: ["अर्जुन", "अर्जून"],
  Tara: ["तारा", "टारा"],
  Kabir: ["कबीर"],
  Zoya: ["ज़ोया", "जोया"],
  Dev: ["देव"]
};

const GREETING = /^(?:(?:hey|hi|hello|yo|okay|ok|listen|अरे|हे|ओ|हेलो|सुनो|चलो|ऐ)[\s,]*)?$/u;
const DESCRIPTION = /^(?:owns|owned|paid|pays|bought|bids|just|already|has|had|got|wins|won|lost|went|is|was|said|told|ने|के पास|का|की|को|है|गई|गया)(?:[\s,.?!।]|$)/u;
const QUESTION = /(?:\b(?:what|when|how|would|want|wanna|will|can|could|why|think|trade|buy|sell|take|give|deal|offer|agree|counter)\b|क्या|कैसे|क्यों|कितने|बताओ|करोगी|करोगे|सौदा|खरीद|बेच|बोली|लेगी|लोगे|दोगी|दोगे)/u;
const DIRECT_REACTION = /\b(?:come on|seriously|no way|not fair|fair enough|give me a break|you kidding|that's wild|too much|tell me|joke)\b|भाव मत खाओ|इतना भाव|मज़ाक|मजाक|अरे यार|नहीं यार|सुनो|सीधी बात/u;

export function addressedBot(text: string, bots: { id: string }[]) {
  const spoken = text.normalize("NFC").trim().toLowerCase();
  for (const bot of bots) {
    const { name } = botCharacter(bot.id);
    for (const alias of [name.toLowerCase(), ...(HINDI_ALIASES[name] ?? [])]) {
      const pattern = new RegExp(`(?<![\\p{L}\\p{M}])${alias}(?![\\p{L}\\p{M}])`, "u");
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
