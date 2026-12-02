import { botCharacter } from "../engine/botCharacters";
import type { BotChatLanguage, BotChatTone } from "../network/protocol";

const FEMALE_NAMES = /(?:^|[\s\-_(])(swara|स्वरा|kavya|काव्या|ananya|अनन्या|aarti|priya|neerja|नीरजा|meera|diya|aashi|lavanya|kalpana|heera|lekha|veena|samantha|zira|jenny|aria|sonia|hazel|susan|ava|emma|libby|natasha|clara|michelle|karen|moira|tessa|victoria)(?=$|[\s\-_).])/u;
const MALE_NAMES = /(?:^|[\s\-_(])(madhur|मधुर|arjun|अर्जुन|aarav|आरव|kunal|rehaan|dhruv|prabhat|प्रभात|hemant|ravi|rishi|alex|david|daniel|mark|guy|ryan|george|andrew|brian|william|liam|thomas|christopher|eric|roger|steffan)(?=$|[\s\-_).])/u;
const CHILD_VOICES = /(?:^|[\s\-_(])(ana|maisie)(?=$|[\s\-_).])/u;

const DEVANAGARI_SPEAKER_CANON: Record<string, string> = {
  "स्वरा": "swara",
  "काव्या": "kavya",
  "अनन्या": "ananya",
  "नीरजा": "neerja",
  "मधुर": "madhur",
  "अर्जुन": "arjun",
  "आरव": "aarav",
  "प्रभात": "prabhat",
};

function canonicalSpeaker(raw: string | undefined) {
  if (!raw) return undefined;
  return DEVANAGARI_SPEAKER_CANON[raw] ?? raw;
}

export function selectBotVoice(
  voices: readonly SpeechSynthesisVoice[],
  botId: string,
  language: BotChatLanguage = "en-IN",
): SpeechSynthesisVoice | undefined {
  const { gender, voiceIndex } = botCharacter(botId);
  const locale = language.toLowerCase();
  const baseLanguage = locale.split("-")[0];

  type Candidate = {
    voice: SpeechSynthesisVoice;
    voiceGender?: string;
    speaker: string;
    quality: number;
    exactLocale: boolean;
    multilingualFallback: boolean;
  };

  const candidates: Candidate[] = voices.flatMap((voice) => {
    const voiceLocale = voice.lang.toLowerCase().replaceAll("_", "-");
    const name = voice.name.toLowerCase();
    const isSameBase = voiceLocale.split("-")[0] === baseLanguage;
    const isMultilingualNeural = /\bmultilingual\b/.test(name) && /natural|neural|online/.test(name);
    // Microsoft Multilingual Online Natural voices (e.g. Emma/Ava/Andrew Multilingual)
    // natively speak fluent Devanagari Hindi and Hinglish even though their tag is en-US.
    if (!isSameBase && !(baseLanguage === "hi" && isMultilingualNeural)) return [];

    const speakerName = name.replace(/(?:indic|multilingual)?neural\b/g, "");
    const femaleName = canonicalSpeaker(speakerName.match(FEMALE_NAMES)?.[1]);
    const maleName = canonicalSpeaker(speakerName.match(MALE_NAMES)?.[1]);
    const labeledGender = name.match(/\b(female|male)\b/)?.[1];
    // Chrome exposes "Google US English" without a gender label; it is a natural female voice.
    const inferredGoogleFemale = !labeledGender && !femaleName && !maleName && /google us english/.test(name) ? "female" : undefined;
    const voiceGender = labeledGender ?? (femaleName ? "female" : maleName ? "male" : inferredGoogleFemale);
    // Avoid assigning child voices (e.g. Microsoft Ana / Maisie) to adult game characters when adult voices exist.
    if (CHILD_VOICES.test(name)) return [];
    const premium = /neural|natural|enhanced|premium|online|dragonhd|mai-voice|\bgoogle\b/.test(name);
    const multilingualBonus = Number(isMultilingualNeural && isSameBase);
    const quality = Number(premium) * 2 + Number(!voice.localService) + multilingualBonus;
    const speaker = femaleName ?? maleName ?? name;
    return [{
      voice,
      voiceGender,
      speaker,
      quality,
      exactLocale: isSameBase && voiceLocale === locale,
      multilingualFallback: !isSameBase && isMultilingualNeural,
    }];
  }).sort((a, b) =>
    Number(a.multilingualFallback) - Number(b.multilingualFallback)
    || Number(b.exactLocale) - Number(a.exactLocale)
    || b.quality - a.quality
    || a.speaker.localeCompare(b.speaker)
    || a.voice.voiceURI.localeCompare(b.voice.voiceURI)
  );

  const distinct = new Map<string, Candidate>();
  for (const candidate of candidates) {
    if (!distinct.has(candidate.speaker)) distinct.set(candidate.speaker, candidate);
  }
  const available = [...distinct.values()];
  const nativeOnly = available.filter(candidate => !candidate.multilingualFallback);
  const matching = available.filter((candidate) => candidate.voiceGender === gender);
  const unknown = nativeOnly.filter((candidate) => candidate.voiceGender === undefined);

  if (matching[voiceIndex]) return matching[voiceIndex].voice;

  // Assign unlabeled native voices in seat order, skipping seats that already have a matching speaker.
  const otherGenderCount = nativeOnly.length - nativeOnly.filter(c => c.voiceGender === gender).length - unknown.length;
  const earlierOtherSeats = voiceIndex + Number(gender === "male");
  const unnamedIndex = voiceIndex - matching.length + Math.max(0, earlierOtherSeats - otherGenderCount);
  if (unknown[unnamedIndex]) return unknown[unnamedIndex].voice;

  const fallback = matching.length ? matching : unknown.length ? unknown : available;
  return fallback[voiceIndex % fallback.length]?.voice;
}

const PROSODY: Record<BotChatTone, { rate: number; pitch: number }> = {
  calm: { rate: 0, pitch: 0 },
  playful: { rate: 0.05, pitch: 0.07 },
  firm: { rate: -0.07, pitch: -0.09 },
  pleased: { rate: 0.03, pitch: 0.06 },
  disappointed: { rate: -0.08, pitch: -0.07 },
  surprised: { rate: 0.07, pitch: 0.11 },
};

export function prepareSpokenText(text: string, language: BotChatLanguage = "en-IN"): string {
  const unit = language === "hi-IN" ? " रुपये" : " rupees";
  return text
    .replace(/\[[^\]]+\]\s*/g, "")
    .replace(/[*_`~#]+/g, "")
    .replace(/₹\s*(\d[\d,]*)/g, (_, num: string) => `${num.replace(/,/g, "")}${unit}`)
    .replace(/\s+/g, " ")
    .trim();
}

export function createBotUtterance(
  text: string,
  botId: string,
  language: BotChatLanguage = "en-IN",
  tone: BotChatTone = "calm",
): SpeechSynthesisUtterance {
  const character = botCharacter(botId);
  const spoken = prepareSpokenText(text, language) || text;
  const utterance = new SpeechSynthesisUtterance(spoken);
  utterance.lang = language;
  const expression = PROSODY[tone] ?? PROSODY.calm;
  utterance.rate = Math.max(0.75, Math.min(1.28, Number((character.rate + expression.rate).toFixed(2))));
  utterance.pitch = Math.max(0.65, Math.min(1.4, Number((character.pitch + expression.pitch).toFixed(2))));
  const voice = selectBotVoice(window.speechSynthesis.getVoices(), botId, language);
  if (voice) utterance.voice = voice;
  return utterance;
}
