import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VoiceChannel } from "./BotConversation";
import type { useRoomVoice } from "../network/useRoomVoice";
import type { Player } from "../engine/types";

type VoiceHandle = ReturnType<typeof useRoomVoice>;

function stubVoice(overrides: Partial<VoiceHandle> = {}): VoiceHandle {
  return {
    status: "joined",
    speakerOn: true,
    micOn: false,
    micBusy: false,
    muted: true,
    peers: [],
    track: undefined,
    audioBlocked: false,
    localSpeaking: false,
    remoteSpeaking: false,
    toggleMic: vi.fn(),
    toggleSpeaker: vi.fn(),
    setMicOn: vi.fn(async () => undefined),
    setSpeakerOn: vi.fn(),
    enableAudio: vi.fn(),
    leave: vi.fn(),
    clearError: vi.fn(),
    error: undefined,
    ...overrides,
  };
}

const players: Player[] = [
  { id: "p1", name: "Asha", color: "#d94f3d", cash: 1500, position: 0, inJail: false, jailTurns: 0, getOutOfJailCards: 0, bankrupt: false },
  { id: "ai-1", name: "AI Mira", color: "#3b82f6", cash: 1500, position: 0, inJail: false, jailTurns: 0, getOutOfJailCards: 0, bankrupt: false, bot: true },
  { id: "ai-2", name: "AI Arjun", color: "#10b981", cash: 1500, position: 0, inJail: false, jailTurns: 0, getOutOfJailCards: 0, bankrupt: false, bot: true },
  { id: "ai-3", name: "AI Tara", color: "#f59e0b", cash: 1500, position: 0, inJail: false, jailTurns: 0, getOutOfJailCards: 0, bankrupt: false, bot: true },
];

afterEach(() => vi.unstubAllGlobals());

describe("PUBG-style on-board voice controls", () => {
  it("renders only the two compact mic and speaker icons without legacy chat panels or controls", () => {
    vi.stubGlobal("navigator", { language: "en-IN" });
    const html = renderToStaticMarkup(createElement(VoiceChannel, {
      players,
      localId: "p1",
      connected: true,
      botsAvailable: true,
      voice: stubVoice({ speakerOn: true, micOn: false }),
      entries: [],
      pending: false,
      onSend: vi.fn(() => true),
    }));

    expect(html).toContain('data-control="speaker"');
    expect(html).toContain('data-control="mic"');
    expect(html).toContain('data-control="speaker" data-active="true"');
    expect(html).toContain('data-control="mic" data-active="false"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');

    // Verify all legacy panel elements and labels are completely removed.
    expect(html).not.toMatch(/Voice Chat|Join voice chat|Call bots by name|Read (?:bot )?replies aloud/i);
    expect(html).not.toMatch(/<dialog\b|<input\b|<select\b|<textarea\b/i);
  });

  it("shows independent speaker/mic states and surfaces non-blocking error notices cleanly", () => {
    vi.stubGlobal("navigator", { language: "en-IN" });
    const mutedSpeakerLiveMic = renderToStaticMarkup(createElement(VoiceChannel, {
      players,
      localId: "p1",
      connected: true,
      botsAvailable: true,
      voice: stubVoice({ speakerOn: false, micOn: true, localSpeaking: true }),
      entries: [],
      pending: false,
      onSend: vi.fn(() => true),
    }));
    expect(mutedSpeakerLiveMic).toContain('data-control="speaker" data-active="false"');
    expect(mutedSpeakerLiveMic).toContain('data-control="mic" data-active="true"');
    expect(mutedSpeakerLiveMic).toContain('data-speaking="true"');

    const denied = renderToStaticMarkup(createElement(VoiceChannel, {
      players,
      localId: "p1",
      connected: true,
      botsAvailable: true,
      voice: stubVoice({ speakerOn: true, micOn: false }),
      entries: [],
      pending: false,
      error: "Microphone blocked. Allow microphone access in your browser to talk.",
      onSend: vi.fn(() => true),
    }));
    expect(denied).toContain("Microphone blocked");
    expect(denied).toContain('data-control="speaker" data-active="true"');
  });
});
