import { afterEach, describe, expect, it, vi } from "vitest";
import { createBotUtterance, selectBotVoice } from "./botVoice";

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

  it("keeps the Hindi locale and distinct delivery when only English is available", () => {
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

    const mira = createBotUtterance("नमस्ते!", "bot1", "hi-IN");
    const tara = createBotUtterance("नमस्ते!", "bot3", "hi-IN");

    expect(mira).toMatchObject({ text: "नमस्ते!", lang: "hi-IN", voice: null });
    expect(tara.rate).toBeGreaterThan(mira.rate);
    expect(tara.pitch).toBeGreaterThan(mira.pitch);
    const firm = createBotUtterance("इतने में सौदा नहीं होगा।", "bot3", "hi-IN", "firm");
    expect(firm.rate).toBeLessThan(tara.rate);
    expect(firm.pitch).toBeLessThan(tara.pitch);
    expect(getVoices).toHaveBeenCalledTimes(3);
  });
});
