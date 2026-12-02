import { getBoard } from "../src/engine/board";
import { calculateRent } from "../src/engine/reducer";
import type { GameState } from "../src/engine/types";
import { hinglishHindiCue } from "../src/network/protocol";
import type { BotChatLanguage } from "../src/network/protocol";
import { mentionedDeeds } from "./botDeeds";

const PRICE = /\b(?:price|cost|costs|keemat|kimat|qeemat|daam)\b|कीमत|क़ीमत|दाम|प्राइस|कॉस्ट/u;
const RENT = /\b(?:rent|kiraya)\b|किराया|किराये|किराए|रेंट/u;
const QUESTION = /\b(?:what(?:['’]s| is)?|how much|tell me|kitna|kitne|kitni|kya|batao)\b|कितन[ाेी]|क्या|बताओ|बताइए/u;
const OTHER_INTENT = /\b(?:worth|fair|good|bad|deal|trade|swap|offer|bid|auction|sell|counter|cheap|expensive|discount|drop|should|would|could|mortgage|value|compare|versus|why|who|where|when|or|if|unless|with|my|your|own|owe|due|paid|house|houses|hotel|hotels|set|change|raise|reduce|boli|sauda|sahi|bechoge)\b|सही|अच्छ[ाेी]|महँग[ाेी]|सस्त[ाेी]|चाहिए|बोली|सौदा|नीलामी|बेच|ऑफ़र|ऑफर|फाइनल|आखिरी|गिरवी|छूट|मकान|होटल|बदल|बढ़ा|घटा|अगर|यदि|क्यों|कौन|कब|कहाँ/u;
const FOLLOW_UP = /^(?:(?:and )?(?:what(?:['’]s| is) (?:its|that deed['’]s) (?:list |purchase )?(?:price|cost|rent)|how much (?:does it cost|is (?:its|the) rent))|(?:और\s+)?(?:इसकी|उसकी|इसका|उसका)\s+(?:कीमत|क़ीमत|दाम|किराया|रेंट)\s+(?:क्या|कितना|कितनी)\s+(?:है|हैं))[?।!\s]*$/u;
const DICE_CONDITION = /(?:\b(?:if i roll|if the dice (?:total|show)|(?:(?:with|at|on) (?:a )?)?dice total(?: of| is)?|(?:for|on|with) a roll of)\s+(?:an?\s+)?|(?:पासों? (?:का योग|का जोड़|में|पर)|डाइस(?: का)? टोटल)\s*)([0-9०-९]{1,2})(?:\s+(?:आए|आया|हो))?(?=$|[\s?.।!,])/u;
const RUPEES = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

function diceValue(value: string): number {
  return Number(value.replace(/[०-९]/gu, digit => String(digit.charCodeAt(0) - 0x0966)));
}

function normalizeDeedMentions(text: string): string {
  // The nasal vowel and hard C in this name are lost by the shared consonant matcher.
  return text.normalize("NFC").replace(/गोलक[ोु](?:ं|ण्|न्)?डा?\s+फ\u093c?ोर्ट/gu, "Golconda Fort");
}

export function factualBotReply(
  state: GameState,
  text: string,
  language: BotChatLanguage | undefined,
  previousQuestion?: string
): string | undefined {
  const question = text.normalize("NFC").toLowerCase().trim();
  const asksPrice = PRICE.test(question);
  const asksRent = RENT.test(question);
  if (asksPrice === asksRent || (!QUESTION.test(question) && !question.endsWith("?"))) return undefined;

  const roll = asksRent ? DICE_CONDITION.exec(question) : null;
  const plainQuestion = roll ? question.replace(roll[0], "") : question;
  const intentText = plainQuestion.replace(/^(?:and\s+|और\s+)/u, "");
  if (OTHER_INTENT.test(intentText) || /\b(?:and|also|as well|plus)\b|और|[?।].+\S/u.test(intentText)) {
    return undefined;
  }

  const board = getBoard(state.boardSize, state.city);
  const named = mentionedDeeds(board, normalizeDeedMentions(question));
  const candidates = !named.length && previousQuestion && FOLLOW_UP.test(question)
    ? mentionedDeeds(board, normalizeDeedMentions(previousQuestion))
    : named;
  const [deed, anotherDeed] = candidates;
  if (!deed || anotherDeed) return undefined;
  const hindi = language === "hi-IN" || (language === undefined && hinglishHindiCue(question));

  if (asksPrice) {
    const price = RUPEES.format(deed.price);
    return hindi ? `उसकी कीमत ${price} रुपये है।` : `${deed.name} is listed at ${price} rupees.`;
  }

  const dice = roll ? diceValue(roll[1] ?? "") : 0;
  if (deed.kind === "utility" ? dice < 2 || dice > 12 : Boolean(roll)) return undefined;
  const amount = calculateRent(state, deed.position, dice);
  if (!Number.isFinite(amount)) return undefined;
  const rent = RUPEES.format(amount);
  if (deed.kind === "utility") {
    return hindi
      ? `पासों का योग ${dice} हो तो ${deed.name} का सामान्य किराया ${rent} रुपये है।`
      : `On a dice total of ${dice}, the standard rent for ${deed.name} is ${rent} rupees.`;
  }
  return hindi
    ? `${deed.name} का सामान्य किराया ${rent} रुपये है।`
    : `The standard rent for ${deed.name} is ${rent} rupees.`;
}
