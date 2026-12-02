import { afterEach, describe, expect, it, vi } from "vitest";
import { createBotUtterance, prepareSpokenText, selectBotVoice } from "./botVoice";

function voice(name: string, lang: string, localService = true): SpeechSynthesisVoice {
  return { name, lang, localService, default: false, voiceURI: `${lang}:${name}` };
}

afterEach(() => vi.unstubAllGlobals());

describe("bot voice selection", () => {
  it("picks different female and male Hindi speakers for all six bots when available", () => {
    const voices = [
      voice("Microsoft Swara Online (Natural) - Hindi (India)", "hi-IN"),
      voice("hi-IN-KavyaNeural", "hi-IN"),
      voice("hi-IN-AnanyaNeural", "hi-IN"),
      voice("Microsoft Madhur Online (Natural) - Hindi (India)", "hi-IN"),
      voice("hi-IN-AaravNeural", "hi-IN"),
      voice("hi-IN-ArjunNeural", "hi-IN"),
    ];
    const botIds = ["bot1", "bot2", "bot3", "bot4", "bot5", "bot6"];
    const selected = botIds.map((id) => selectBotVoice(voices, id, "hi-IN"));

    expect(selected).toEqual([voices[2], voices[4], voices[1], voices[5], voices[0], voices[3]]);
    const reordered = [...voices].reverse();
    expect(botIds.map((id) => selectBotVoice(reordered, id, "hi-IN"))).toEqual(selected);
  });

  it("recognizes Edge Devanagari Hindi voices and Multilingual neural voices for Mira, Arjun, and Tara", () => {
    const swara = voice("Microsoft स्वरा Online (Natural) - Hindi (India)", "hi-IN", false);
    const madhur = voice("Microsoft मधुर Online (Natural) - Hindi (India)", "hi-IN", false);
    const ava = voice("Microsoft Ava Multilingual Online (Natural) - English (United States)", "en-US", false);
    const emma = voice("Microsoft Emma Multilingual Online (Natural) - English (United States)", "en-US", false);
    const andrew = voice("Microsoft Andrew Multilingual Online (Natural) - English (United States)", "en-US", false);
    const voices = [swara, madhur, ava, emma, andrew];

    expect(selectBotVoice(voices, "ai-1", "hi-IN")).toBe(swara);
    expect(selectBotVoice(voices, "ai-2", "hi-IN")).toBe(madhur);
    const taraVoice = selectBotVoice(voices, "ai-3", "hi-IN");
    expect(taraVoice).not.toBe(swara);
    expect([ava, emma]).toContain(taraVoice);
  });

  it("assigns three distinct Google neural voices on Chrome instead of local SAPI fallback", () => {
    const david = voice("Microsoft David - English (United States)", "en-US", true);
    const zira = voice("Microsoft Zira - English (United States)", "en-US", true);
    const ukFemale = voice("Google UK English Female", "en-GB", false);
    const ukMale = voice("Google UK English Male", "en-GB", false);
    const usFemale = voice("Google US English", "en-US", false);
    const voices = [david, zira, usFemale, ukFemale, ukMale];

    const mira = selectBotVoice(voices, "ai-1", "en-IN");
    const arjun = selectBotVoice(voices, "ai-2", "en-IN");
    const tara = selectBotVoice(voices, "ai-3", "en-IN");
    expect(arjun).toBe(ukMale);
    expect(new Set([mira, arjun, tara]).size).toBe(3);
    expect([mira, tara]).toContain(ukFemale);
    expect([mira, tara]).toContain(usFemale);
  });

  it("prefers natural Indian English voices and groups versions of the same speaker", () => {
    const heera = voice("Microsoft Heera - English (India)", "en-IN");
    const neerja = voice("Microsoft Neerja Online (Natural) - English (India)", "en-IN", false);
    const alternateNeerja = voice("en-IN-NeerjaNeural", "en-IN");
    const ravi = voice("Microsoft Ravi - English (India)", "en-IN");
    const prabhat = voice("Microsoft Prabhat (Natural) - English (India)", "en_IN");
    const sonia = voice("Microsoft Sonia (Natural) - English (United Kingdom)", "en-GB");
    const voices = [heera, neerja, alternateNeerja, ravi, prabhat, sonia];

    expect(selectBotVoice(voices, "bot1")).toBe(neerja);
    expect(selectBotVoice(voices, "bot2")).toBe(prabhat);
    expect(selectBotVoice(voices, "bot3")).toBe(heera);
    expect(selectBotVoice(voices, "bot4")).toBe(ravi);
    expect(selectBotVoice([sonia], "bot1")).toBe(sonia);
  });

  it("uses separate unlabeled voices for seats with no known matching speaker", () => {
    const voices = [voice("Swara", "hi-IN"), voice("Madhur", "hi-IN"), voice("Voice A", "hi"), voice("Voice B", "hi")];

    expect(selectBotVoice(voices, "bot3", "hi-IN")).toBe(voices[2]);
    expect(selectBotVoice(voices, "bot4", "hi-IN")).toBe(voices[3]);
    expect(selectBotVoice([voices[0]], "bot3", "hi-IN")).toBe(voices[0]);
  });

  it("never picks child voices like Microsoft Ana or Maisie over adult neural voices", () => {
    const ana = voice("Microsoft Ana Online (Natural) - English (United States)", "en-US", false);
    const maisie = voice("Microsoft Maisie Online (Natural) - English (United Kingdom)", "en-GB", false);
    const neerja = voice("Microsoft Neerja Online (Natural) - English (India)", "en-IN", false);
    const emma = voice("Microsoft Emma Multilingual Online (Natural) - English (United States)", "en-US", false);
    const prabhat = voice("Microsoft Prabhat Online (Natural) - English (India)", "en-IN", false);
    const voices = [ana, maisie, neerja, emma, prabhat];

    expect(selectBotVoice(voices, "ai-1", "en-IN")).toBe(neerja);
    expect(selectBotVoice(voices, "ai-2", "en-IN")).toBe(prabhat);
    expect(selectBotVoice(voices, "ai-3", "en-IN")).toBe(emma);
  });

  it("keeps one consistent bilingual speaker per character across Hindi and English in bilingual mode", () => {
    const swara = voice("Microsoft स्वरा Online (Natural) - Hindi (India)", "hi-IN", false);
    const madhur = voice("Microsoft मधुर Online (Natural) - Hindi (India)", "hi-IN", false);
    const emma = voice("Microsoft Emma Multilingual Online (Natural) - English (United States)", "en-US", false);
    const neerja = voice("Microsoft Neerja Online (Natural) - English (India)", "en-IN", false);
    const prabhat = voice("Microsoft Prabhat Online (Natural) - English (India)", "en-IN", false);
    const voices = [neerja, prabhat, swara, madhur, emma];

    // Exact same speaker whether speaking Hindi OR English!
    expect(selectBotVoice(voices, "ai-1", "hi-IN", "bilingual")).toBe(swara);
    expect(selectBotVoice(voices, "ai-1", "en-IN", "bilingual")).toBe(swara);
    expect(selectBotVoice(voices, "ai-2", "hi-IN", "bilingual")).toBe(madhur);
    expect(selectBotVoice(voices, "ai-2", "en-IN", "bilingual")).toBe(madhur);
    expect(selectBotVoice(voices, "ai-3", "hi-IN", "bilingual")).toBe(emma);
    expect(selectBotVoice(voices, "ai-3", "en-IN", "bilingual")).toBe(emma);
    expect(prepareSpokenText("Wait — ₹350 to ₹250?", "en-IN")).toBe("Wait, 350 rupees to 250 rupees?");
  });

  it("keeps the Hindi locale, cleans rupee symbols, and preserves distinct delivery when only English is available", () => {
    class MockUtterance {
      lang = "";
      rate = 1;
      pitch = 1;
      voice = null;
      constructor(public text: string) {}
    }
    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    const getVoices = vi.fn(() => [voice("Microsoft Prabhat (Natural)", "en-IN")]);
    vi.stubGlobal("window", { speechSynthesis: { getVoices } });

    expect(prepareSpokenText("Only ₹250 for Marine Drive?", "en-IN")).toBe("Only 250 rupees for Marine Drive?");
    expect(prepareSpokenText("[firm] ₹300 से कम नहीं।", "hi-IN")).toBe("300 रुपये से कम नहीं।");

    const mira = createBotUtterance("नमस्ते!", "bot1", "hi-IN");
    const tara = createBotUtterance("नमस्ते!", "bot3", "hi-IN");

    expect(mira).toMatchObject({ text: "नमस्ते!", lang: "hi-IN", voice: null });
    expect(tara.rate).toBeGreaterThan(mira.rate);
    expect(tara.pitch).toBeGreaterThan(mira.pitch);
    const firm = createBotUtterance("इतने में सौदा नहीं होगा।", "bot3", "hi-IN", "firm");
    expect(firm.rate).toBeLessThan(tara.rate);
    expect(firm.pitch).toBeLessThan(tara.pitch);
    expect(getVoices).toHaveBeenCalledTimes(3);

    // Neural voices must keep natural human formants (pitch near 1.0, never warped to 0.77 or 1.24).
    const neuralVoices = [
      voice("Microsoft स्वरा Online (Natural) - Hindi (India)", "hi-IN", false),
      voice("Microsoft मधुर Online (Natural) - Hindi (India)", "hi-IN", false),
      voice("Microsoft Emma Multilingual Online (Natural) - English (United States)", "en-US", false),
    ];
    vi.stubGlobal("window", { speechSynthesis: { getVoices: () => neuralVoices } });
    const arjunNeural = createBotUtterance("वाह, क्या चाल है।", "ai-2", "hi-IN", "deadpan", "bilingual");
    const taraNeural = createBotUtterance("धमाका!", "ai-3", "hi-IN", "excited", "bilingual");
    expect(arjunNeural.pitch).toBeGreaterThanOrEqual(0.96);
    expect(taraNeural.pitch).toBeLessThanOrEqual(1.04);
  });
});
