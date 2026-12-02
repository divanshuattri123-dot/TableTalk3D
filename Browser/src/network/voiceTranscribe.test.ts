import { describe, expect, it, vi } from "vitest";
import { readVoiceTranscribe, transcribeVoiceClip, VOICE_FAST_STT_MODEL, VOICE_STT_MODEL } from "../../party/voiceTranscribe";

describe("server voice transcription fallback", () => {
  it("validates audio payload size and base64 format", () => {
    expect(readVoiceTranscribe({ type: "voice_transcribe", requestId: "r1", audio: "short" })).toBeUndefined();
    expect(readVoiceTranscribe({ type: "voice_transcribe", requestId: "r1", audio: "!".repeat(800) })).toBeUndefined();
    const valid = readVoiceTranscribe({ type: "voice_transcribe", requestId: "r1", audio: "A".repeat(800), language: "hi-IN" });
    expect(valid).toEqual({ type: "voice_transcribe", requestId: "r1", audio: "A".repeat(800), language: "hi-IN" });
  });

  it("uses fast Deepgram Nova-3 first (en when English-locked, multi otherwise) and falls back to Whisper cleanly", async () => {
    const novaRun = vi.fn(async (model: string) => {
      if (model === VOICE_FAST_STT_MODEL) {
        return {
          results: {
            channels: [{
              detected_language: "hi",
              alternatives: [{ transcript: "  अर्जुन, इतनी बोली क्यों लगा रहे हो?  " }],
            }],
          },
        };
      }
      return { text: "" };
    });
    const req = readVoiceTranscribe({ type: "voice_transcribe", requestId: "r2", audio: "A".repeat(900) })!;
    await expect(transcribeVoiceClip({ run: novaRun }, req, "auto")).resolves.toEqual({
      text: "अर्जुन, इतनी बोली क्यों लगा रहे हो?",
      language: "hi-IN",
    });
    expect(novaRun).toHaveBeenCalledTimes(1);
    expect(novaRun).toHaveBeenCalledWith(VOICE_FAST_STT_MODEL, expect.objectContaining({ language: "multi" }));

    // When Nova-3 fails, falls back to Whisper and filters hallucinations cleanly.
    const fallbackRun = vi.fn(async (model: string) => {
      if (model === VOICE_FAST_STT_MODEL) throw new Error("nova busy");
      return { text: "Hello Tara!", transcription_info: { language: "en" } };
    });
    await expect(transcribeVoiceClip({ run: fallbackRun }, req, "en-IN")).resolves.toEqual({
      text: "Hello Tara!",
      language: "en-IN",
    });
    expect(fallbackRun).toHaveBeenCalledWith(VOICE_FAST_STT_MODEL, expect.objectContaining({ language: "en" }));
    expect(fallbackRun).toHaveBeenCalledWith(VOICE_STT_MODEL, expect.objectContaining({ vad_filter: true }));

    const silentRun = vi.fn(async () => ({ text: "Thank you for watching." }));
    await expect(transcribeVoiceClip({ run: silentRun }, req)).resolves.toEqual({ text: "" });
  });
});
