import { describe, expect, it, vi } from "vitest";
import { readVoiceTranscribe, transcribeVoiceClip, VOICE_STT_MODEL } from "../../party/voiceTranscribe";

describe("server Whisper voice transcription fallback", () => {
  it("validates audio payload size and base64 format", () => {
    expect(readVoiceTranscribe({ type: "voice_transcribe", requestId: "r1", audio: "short" })).toBeUndefined();
    expect(readVoiceTranscribe({ type: "voice_transcribe", requestId: "r1", audio: "!".repeat(800) })).toBeUndefined();
    const valid = readVoiceTranscribe({ type: "voice_transcribe", requestId: "r1", audio: "A".repeat(800), language: "hi-IN" });
    expect(valid).toEqual({ type: "voice_transcribe", requestId: "r1", audio: "A".repeat(800), language: "hi-IN" });
  });

  it("transcribes Hindi and English speech cleanly and filters silence hallucinations", async () => {
    const run = vi.fn(async () => ({
      text: "  अर्जुन, इतनी बोली क्यों लगा रहे हो?  ",
      transcription_info: { language: "hi" },
    }));
    const req = readVoiceTranscribe({ type: "voice_transcribe", requestId: "r2", audio: "A".repeat(900) })!;
    await expect(transcribeVoiceClip({ run }, req)).resolves.toEqual({
      text: "अर्जुन, इतनी बोली क्यों लगा रहे हो?",
      language: "hi-IN",
    });
    expect(run).toHaveBeenCalledWith(VOICE_STT_MODEL, expect.objectContaining({ vad_filter: true }));

    const silentRun = vi.fn(async () => ({ text: "Thank you for watching." }));
    await expect(transcribeVoiceClip({ run: silentRun }, req)).resolves.toEqual({ text: "" });
  });
});
