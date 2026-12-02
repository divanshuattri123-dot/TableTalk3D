import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBotCalls } from "./useBotCalls";

const effects = vi.hoisted(() => ({ cleanup: [] as Array<() => void> }));

vi.mock("react", () => ({
  useEffect: (effect: () => (() => void) | undefined) => {
    const cleanup = effect();
    if (cleanup) effects.cleanup.push(cleanup);
  },
  useRef: <T>(current: T) => ({ current }),
  useState: <T>(initial?: T | (() => T)) => [
    typeof initial === "function" ? (initial as () => T)() : initial,
    vi.fn(),
  ],
}));

const track = { readyState: "live" } as MediaStreamTrack;

describe("bot speech capture", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    effects.cleanup.splice(0).reverse().forEach(cleanup => cleanup());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("sends the final browser transcript once even when the earlier interim words differ", () => {
    let recognition: Recognition;
    class Recognition {
      onresult?: (event: { resultIndex: number; results: unknown[] }) => void;
      onend?: () => void;
      start() {}
      abort() {}
      constructor() { recognition = this; }
    }
    vi.stubGlobal("window", { SpeechRecognition: Recognition, setTimeout, clearTimeout });
    const onWords = vi.fn();
    useBotCalls(track, true, false, "en-IN", onWords);

    recognition!.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: "Mira, trade Park" }, isFinal: false }] });
    vi.advanceTimersByTime(600);
    expect(onWords).not.toHaveBeenCalled();

    const final = { 0: { transcript: "Mira, trade Park Place for 250" }, isFinal: true };
    recognition!.onresult?.({ resultIndex: 0, results: [final] });
    vi.advanceTimersByTime(60);
    recognition!.onresult?.({ resultIndex: 0, results: [final] });
    recognition!.onend?.();
    expect(onWords.mock.calls).toEqual([["Mira, trade Park Place for 250"]]);
  });

  it("submits a valid capped WAV for sustained speech instead of dropping the entire clip", () => {
    const processor = { connect: vi.fn(), disconnect: vi.fn(), onaudioprocess: undefined as
      ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | undefined };
    class AudioContext {
      state = "running";
      sampleRate = 48_000;
      destination = {};
      createMediaStreamSource() { return { connect: vi.fn(), disconnect: vi.fn() }; }
      createScriptProcessor() { return processor; }
      createGain() { return { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }; }
      async close() {}
    }
    vi.stubGlobal("window", {});
    vi.stubGlobal("AudioContext", AudioContext);
    vi.stubGlobal("MediaStream", class MediaStream {});
    const onTranscribe = vi.fn(async (_audio: string, _locale?: string) => ({ text: "Mira, do you want to trade?" }));
    useBotCalls(track, true, false, "en-IN", vi.fn(), undefined, onTranscribe);

    const samples = new Float32Array(2048).fill(0.15);
    for (let i = 0; i < 210; i++) {
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => samples } });
    }
    expect(onTranscribe).toHaveBeenCalledOnce();
    const [audio, locale] = onTranscribe.mock.calls[0]!;
    expect(locale).toBe("en-IN");
    expect(audio.length).toBeLessThanOrEqual(335_000);
    expect(atob(audio).slice(0, 4)).toBe("RIFF");
    expect(atob(audio).length).toBeGreaterThan(250_000);
  });
});
