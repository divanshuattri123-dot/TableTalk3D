import { botCharacter } from "../engine/botCharacters";
import type { BotChatLanguage, BotChatTone } from "../network/protocol";

const FEMALE_NAMES = /\b(swara|kavya|ananya|aarti|priya|neerja|meera|diya|aashi|lavanya|kalpana|heera|lekha|veena|samantha|zira|jenny|aria|sonia|hazel|susan)\b/;
const MALE_NAMES = /\b(madhur|arjun|aarav|kunal|rehaan|dhruv|prabhat|hemant|ravi|rishi|alex|david|daniel|mark|guy|ryan|george)\b/;

export function selectBotVoice(
  voices: readonly SpeechSynthesisVoice[],
  botId: string,
  language: BotChatLanguage = "en-IN",
): SpeechSynthesisVoice | undefined {
  const { gender, voiceIndex } = botCharacter(botId);
  const locale = language.toLowerCase();
  const baseLanguage = locale.split("-")[0];
  const candidates = voices.flatMap((voice) => {
    const voiceLocale = voice.lang.toLowerCase().replaceAll("_", "-");
    if (voiceLocale.split("-")[0] !== baseLanguage) return [];

    const name = voice.name.toLowerCase();
    const speakerName = name.replace(/(?:indic|multilingual)?neural\b/g, "");
    const femaleName = speakerName.match(FEMALE_NAMES)?.[1];
    const maleName = speakerName.match(MALE_NAMES)?.[1];
    const labeledGender = name.match(/\b(female|male)\b/)?.[1];
    const voiceGender = labeledGender ?? (femaleName ? "female" : maleName ? "male" : undefined);
    const premium = /neural|natural|enhanced|premium|online|dragonhd|mai-voice/.test(name);
    const quality = Number(premium) * 2 + Number(!voice.localService);
    const speaker = femaleName ?? maleName ?? name;
    return [{ voice, voiceGender, speaker, quality, exactLocale: voiceLocale === locale }];
  }).sort((a, b) => Number(b.exactLocale) - Number(a.exactLocale)
    || b.quality - a.quality
    || a.speaker.localeCompare(b.speaker)
    || a.voice.voiceURI.localeCompare(b.voice.voiceURI));

  const distinct = new Map<string, typeof candidates[number]>();
  for (const candidate of candidates) {
    if (!distinct.has(candidate.speaker)) distinct.set(candidate.speaker, candidate);
  }
  const available = [...distinct.values()];
  const matching = available.filter((candidate) => candidate.voiceGender === gender);
  const unknown = available.filter((candidate) => candidate.voiceGender === undefined);
  if (matching[voiceIndex]) return matching[voiceIndex].voice;

  // Assign unlabeled voices in seat order, skipping seats that already have a matching speaker.
  const otherGenderCount = available.length - matching.length - unknown.length;
  const earlierOtherSeats = voiceIndex + Number(gender === "male");
  const unnamedIndex = voiceIndex - matching.length + Math.max(0, earlierOtherSeats - otherGenderCount);
  if (unknown[unnamedIndex]) return unknown[unnamedIndex].voice;
  const fallback = matching.length ? matching : unknown.length ? unknown : available;
  return fallback[voiceIndex % fallback.length]?.voice;
}

const PROSODY: Record<BotChatTone, { rate: number; pitch: number }> = {
  calm: { rate: 0, pitch: 0 },
  playful: { rate: 0.04, pitch: 0.06 },
  firm: { rate: -0.06, pitch: -0.08 },
  pleased: { rate: 0.02, pitch: 0.05 },
  disappointed: { rate: -0.08, pitch: -0.06 },
  surprised: { rate: 0.06, pitch: 0.1 }
};

export function createBotUtterance(
  text: string,
  botId: string,
  language: BotChatLanguage = "en-IN",
  tone: BotChatTone = "calm",
): SpeechSynthesisUtterance {
  const character = botCharacter(botId);
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = language;
  const expression = PROSODY[tone] ?? PROSODY.calm;
  utterance.rate = character.rate + expression.rate;
  utterance.pitch = character.pitch + expression.pitch;
  const voice = selectBotVoice(window.speechSynthesis.getVoices(), botId, language);
  if (voice) utterance.voice = voice;
  return utterance;
}
