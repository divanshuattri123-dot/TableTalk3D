import { botCharacter } from "../engine/botCharacters";
import type { BotChatLanguage, BotChatTone, BotMicroCue } from "../network/protocol";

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

export type VoiceSelectionMode = "locked" | "bilingual";

/** Returns true if the browser exposes at least one voice capable of reading Devanagari Hindi aloud. */
export function hasHindiCapableVoice(voices: readonly SpeechSynthesisVoice[]): boolean {
  return voices.some(voice => {
    const lang = voice.lang.toLowerCase().replaceAll("_", "-");
    const name = voice.name.toLowerCase();
    return lang.startsWith("hi") || (/\bmultilingual\b/.test(name) && /natural|neural|online/.test(name));
  });
}

/**
 * Picks a distinct neural speaker per character.
 * In "bilingual" mode (used for Auto and Hindi/Hinglish tables), prefers one consistent bilingual speaker
 * per character across Hindi, Hinglish, and English (e.g. Mira -> Swara, Arjun -> Madhur, Tara -> Emma Multilingual)
 * so switching languages mid-conversation never causes a jarring voice or accent jump.
 */
export function selectBotVoice(
  voices: readonly SpeechSynthesisVoice[],
  botId: string,
  language: BotChatLanguage = "en-IN",
  mode: VoiceSelectionMode = "locked",
): SpeechSynthesisVoice | undefined {
  const { gender, voiceIndex } = botCharacter(botId);

  if (mode === "bilingual") {
    const bilingualVoice = selectConsistentBilingualVoice(voices, gender, voiceIndex);
    if (bilingualVoice) return bilingualVoice;
  }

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
    if (CHILD_VOICES.test(name)) return [];
    const isSameBase = voiceLocale.split("-")[0] === baseLanguage;
    const isMultilingualNeural = /\bmultilingual\b/.test(name) && /natural|neural|online/.test(name);
    if (!isSameBase && !(baseLanguage === "hi" && isMultilingualNeural)) return [];

    const speakerName = name.replace(/(?:indic|multilingual)?neural\b/g, "");
    const femaleName = canonicalSpeaker(speakerName.match(FEMALE_NAMES)?.[1]);
    const maleName = canonicalSpeaker(speakerName.match(MALE_NAMES)?.[1]);
    const labeledGender = name.match(/\b(female|male)\b/)?.[1];
    const inferredGoogleFemale = !labeledGender && !femaleName && !maleName && /google us english/.test(name) ? "female" : undefined;
    const voiceGender = labeledGender ?? (femaleName ? "female" : maleName ? "male" : inferredGoogleFemale);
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

  const otherGenderCount = nativeOnly.length - nativeOnly.filter(c => c.voiceGender === gender).length - unknown.length;
  const earlierOtherSeats = voiceIndex + Number(gender === "male");
  const unnamedIndex = voiceIndex - matching.length + Math.max(0, earlierOtherSeats - otherGenderCount);
  if (unknown[unnamedIndex]) return unknown[unnamedIndex].voice;

  const fallback = matching.length ? matching : unknown.length ? unknown : available;
  return fallback[voiceIndex % fallback.length]?.voice;
}

function selectConsistentBilingualVoice(
  voices: readonly SpeechSynthesisVoice[],
  gender: "female" | "male",
  voiceIndex: number,
): SpeechSynthesisVoice | undefined {
  // Prefer voices proven to speak Hindi (Devanagari), Hinglish, AND English consistently:
  // 1) Indian hi-IN neural voices (Swara / Madhur / Kavya / Ananya / Aarav / Arjun)
  // 2) Microsoft Multilingual Online Natural voices (Emma / Ava / Andrew / Brian Multilingual)
  const pool = voices.flatMap(voice => {
    const name = voice.name.toLowerCase();
    const voiceLocale = voice.lang.toLowerCase().replaceAll("_", "-");
    if (CHILD_VOICES.test(name)) return [];
    const isHiNeural = voiceLocale.startsWith("hi") && /natural|neural|online/.test(name);
    const isMultilingualNeural = /\bmultilingual\b/.test(name) && /natural|neural|online/.test(name) && voiceLocale.startsWith("en");
    if (!isHiNeural && !isMultilingualNeural) return [];

    const speakerName = name.replace(/(?:indic|multilingual)?neural\b/g, "");
    const femaleName = canonicalSpeaker(speakerName.match(FEMALE_NAMES)?.[1]);
    const maleName = canonicalSpeaker(speakerName.match(MALE_NAMES)?.[1]);
    const labeledGender = name.match(/\b(female|male)\b/)?.[1];
    const voiceGender = labeledGender ?? (femaleName ? "female" : maleName ? "male" : undefined);
    if (voiceGender !== gender) return [];

    const speaker = femaleName ?? maleName ?? name;
    // Rank warm/lively speakers intentionally: Swara/Madhur first for Mira/Arjun, Emma/Ava Multilingual for Tara!
    const tier = isHiNeural ? 0 : speaker === "emma" ? 1 : speaker === "ava" ? 2 : speaker === "andrew" ? 1 : 3;
    return [{ voice, speaker, tier }];
  }).sort((a, b) => a.tier - b.tier || a.speaker.localeCompare(b.speaker));

  const distinct = new Map<string, SpeechSynthesisVoice>();
  for (const item of pool) {
    if (!distinct.has(item.speaker)) distinct.set(item.speaker, item.voice);
  }
  const ordered = [...distinct.values()];
  if (!ordered.length) return undefined;
  return ordered[voiceIndex] ?? ordered[voiceIndex % ordered.length];
}

const PROSODY: Record<BotChatTone, { rate: number; pitch: number }> = {
  calm: { rate: 0, pitch: 0 },
  playful: { rate: 0.05, pitch: 0.07 },
  firm: { rate: -0.06, pitch: -0.08 },
  pleased: { rate: 0.03, pitch: 0.05 },
  disappointed: { rate: -0.08, pitch: -0.07 },
  surprised: { rate: 0.07, pitch: 0.11 },
  deadpan: { rate: -0.05, pitch: -0.08 },
  excited: { rate: 0.08, pitch: 0.11 },
  relieved: { rate: -0.04, pitch: 0.03 },
  frustrated: { rate: 0.04, pitch: -0.06 },
};

export function prepareSpokenText(text: string, language: BotChatLanguage = "en-IN"): string {
  const unit = language === "hi-IN" ? " रुपये" : " rupees";
  return text
    .replace(/\[[^\]]+\]\s*/g, "")
    .replace(/[*_`~#]+/g, "")
    .replace(/₹\s*(\d[\d,]*)/g, (_, num: string) => `${num.replace(/,/g, "")}${unit}`)
    // Convert em-dashes into brief natural breath pauses so neural TTS doesn't clip across clauses.
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

export function createBotUtterance(
  text: string,
  botId: string,
  language: BotChatLanguage = "en-IN",
  tone: BotChatTone = "calm",
  mode: VoiceSelectionMode = "locked",
): SpeechSynthesisUtterance {
  const character = botCharacter(botId);
  const spoken = prepareSpokenText(text, language) || text;
  const utterance = new SpeechSynthesisUtterance(spoken);
  utterance.lang = language;
  const expression = PROSODY[tone] ?? PROSODY.calm;
  const voice = selectBotVoice(window.speechSynthesis.getVoices(), botId, language, mode);
  if (voice) utterance.voice = voice;

  // Neural/online voices sound dramatically more human when kept near their native pitch (~1.0);
  // aggressive DSP pitch shifts (e.g. 0.77 or 1.24) distort neural formants and make them sound robotic.
  const isNeuralVoice = Boolean(voice && (!voice.localService || /natural|neural|online|google|enhanced|premium/i.test(voice.name)));
  const hiVoiceSpeakingEnglish = Boolean(voice && voice.lang.toLowerCase().startsWith("hi") && language === "en-IN");
  const rateBoost = hiVoiceSpeakingEnglish ? 0.05 : 0;

  if (isNeuralVoice) {
    // Preserve natural human timbre with subtle conversational cadence & tiny pitch nuance only.
    const naturalRate = 1 + (character.rate - 1) * 0.6 + expression.rate * 0.55 + rateBoost;
    const naturalPitch = 1 + (character.pitch - 1) * 0.12 + expression.pitch * 0.22;
    utterance.rate = Math.max(0.9, Math.min(1.12, Number(naturalRate.toFixed(2))));
    utterance.pitch = Math.max(0.96, Math.min(1.04, Number(naturalPitch.toFixed(2))));
  } else {
    utterance.rate = Math.max(0.76, Math.min(1.28, Number((character.rate + expression.rate + rateBoost).toFixed(2))));
    utterance.pitch = Math.max(0.68, Math.min(1.36, Number((character.pitch + expression.pitch).toFixed(2))));
  }
  return utterance;
}

let speechWarmed = false;

/** Pre-warms online neural SpeechSynthesis silently on the first user tap so Turn 1 has zero cold-start lag. */
export function warmBotSpeech(language: BotChatLanguage = "en-IN", mode: VoiceSelectionMode = "bilingual") {
  if (speechWarmed || typeof window === "undefined" || !("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) return;
  if (window.speechSynthesis.speaking || window.speechSynthesis.pending) return;
  speechWarmed = true;
  try {
    const voices = window.speechSynthesis.getVoices();
    const u = new SpeechSynthesisUtterance(" ");
    u.lang = language;
    u.volume = 0;
    u.rate = 2;
    const voice = selectBotVoice(voices, "ai-1", language, mode);
    if (voice) u.voice = voice;
    window.speechSynthesis.speak(u);
  } catch {
    // Warmup is strictly best-effort.
  }
}

let cueAudioCtx: AudioContext | undefined;

/** Plays a subtle 160ms Web Audio micro-reaction cue (never bloats phone memory or requires external MP3s). */
export function playBotMicroCue(cue: BotMicroCue | undefined) {
  if (!cue || typeof window === "undefined") return;
  const Ctor = (globalThis as typeof globalThis & { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  try {
    if (!cueAudioCtx || cueAudioCtx.state === "closed") cueAudioCtx = new Ctor();
    if (cueAudioCtx.state === "suspended") void cueAudioCtx.resume().catch(() => undefined);
    const now = cueAudioCtx.currentTime;
    const osc = cueAudioCtx.createOscillator();
    const gain = cueAudioCtx.createGain();
    osc.connect(gain);
    gain.connect(cueAudioCtx.destination);

    if (cue === "chime") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.14);
    } else if (cue === "amused") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(460, now + 0.12);
    } else if (cue === "gasp") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(380, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.09);
    } else {
      // soft sigh
      osc.type = "sine";
      osc.frequency.setValueAtTime(360, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.18);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.start(now);
    osc.stop(now + 0.19);
  } catch {
    // Micro cues are purely decorative and never block gameplay or voice.
  }
}
