import { useEffect, useRef, useState } from "react";
import type { BotChatLanguage } from "../network/protocol";

const END_OF_SPEECH_PAUSE_MS = 180;
const INTERIM_FALLBACK_PAUSE_MS = 720;

// Universal 16kHz PCM WAV VAD & barge-in thresholds (works identically on Edge, Chrome, Firefox, Safari).
const TARGET_SAMPLE_RATE = 16_000;
const PREROLL_MS = 300;
const VAD_START_RMS = 0.011;
const VAD_KEEP_RMS = 0.008;
const VAD_SILENCE_STOP_MS = 420;
const VAD_MAX_CLIP_MS = 9_000;
const VAD_MIN_LOUD_FRAMES = 2;
const BARGE_IN_RMS = 0.068;
const BARGE_IN_FRAMES = 4;

type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
interface VoiceRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<SpeechResult>; resultIndex?: number }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(track?: MediaStreamTrack): void;
  abort(): void;
}

export type TranscribeAudio = (
  audioBase64: string,
  language?: BotChatLanguage,
) => Promise<{ text: string; language?: BotChatLanguage } | undefined>;

function downsampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (inputRate <= TARGET_SAMPLE_RATE) return new Float32Array(input);
  const ratio = inputRate / TARGET_SAMPLE_RATE;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < outLength) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      accum += input[i] ?? 0;
      count += 1;
    }
    out[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

function encodePcmWavBase64(chunks: readonly Float32Array[], sampleRate: number): string {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, chunk[i] ?? 0));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function isNativeEdgeRecognition(Recognition: unknown) {
  if (typeof navigator === "undefined" || !Recognition) return false;
  // Microsoft Edge desktop exposes native webkitSpeechRecognition but emits empty transcripts for en-IN/hi-IN.
  return /\bEdg\//.test(navigator.userAgent) && String(Recognition).includes("[native code]");
}

export function useBotCalls(
  track: MediaStreamTrack | undefined,
  enabled: boolean,
  paused: boolean,
  locale: BotChatLanguage,
  onWords: (words: string, detectedLanguage?: BotChatLanguage) => void,
  onSpeakingChange?: (speaking: boolean) => void,
  onTranscribe?: TranscribeAudio,
  onBargeIn?: () => void,
) {
  const browser = typeof window !== "undefined" ? (window as Window & {
    SpeechRecognition?: new () => VoiceRecognition;
    webkitSpeechRecognition?: new () => VoiceRecognition;
  }) : undefined;
  const Recognition = browser?.SpeechRecognition ?? browser?.webkitSpeechRecognition;

  const latest = useRef(onWords);
  latest.current = onWords;
  const latestSpeaking = useRef(onSpeakingChange);
  latestSpeaking.current = onSpeakingChange;
  const latestTranscribe = useRef(onTranscribe);
  latestTranscribe.current = onTranscribe;
  const latestBargeIn = useRef(onBargeIn);
  latestBargeIn.current = onBargeIn;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const [useWhisperFallback, setUseWhisperFallback] = useState(() => !Recognition || isNativeEdgeRecognition(Recognition));
  const [voiceError, setVoiceError] = useState<string>();

  // Path A: Browser native SpeechRecognition (fast, zero server cost on Chrome / Safari / Android).
  useEffect(() => {
    setVoiceError(undefined);
    if (useWhisperFallback || !enabled || paused || !track || !Recognition) {
      if (!useWhisperFallback) latestSpeaking.current?.(false);
      return;
    }
    const recognizer = new Recognition();
    let active = true;
    let restart: number | undefined;
    let flushTimer: number | undefined;
    let finalBuffer = "";
    let interimBuffer = "";
    let useTrackArg = true;
    let emptyResults = 0;
    let networkErrors = 0;

    recognizer.lang = locale;
    recognizer.continuous = true;
    recognizer.interimResults = true;

    const clearFlush = () => {
      window.clearTimeout(flushTimer);
      flushTimer = undefined;
    };

    const flush = () => {
      clearFlush();
      const assembled = [finalBuffer, interimBuffer].join(" ").replace(/\s+/g, " ").trim();
      finalBuffer = "";
      interimBuffer = "";
      latestSpeaking.current?.(false);
      if (active && !pausedRef.current && assembled) {
        latest.current(assembled);
      }
    };

    const scheduleFlush = (delay: number) => {
      clearFlush();
      flushTimer = window.setTimeout(flush, delay);
    };

    const switchToServerFallback = (fallbackMessage: string) => {
      active = false;
      clearFlush();
      window.clearTimeout(restart);
      latestSpeaking.current?.(false);
      try { recognizer.abort(); } catch { /* Already stopped. */ }
      if (latestTranscribe.current) {
        setUseWhisperFallback(true);
      } else {
        setVoiceError(fallbackMessage);
      }
    };

    const start = () => {
      if (!active || pausedRef.current || track.readyState !== "live") return;
      try {
        if (useTrackArg) recognizer.start(track);
        else recognizer.start();
      } catch {
        if (useTrackArg) {
          useTrackArg = false;
          try { recognizer.start(); return; } catch { /* Fall through to Whisper fallback. */ }
        }
        switchToServerFallback("Hands-free bot listening is unavailable in this browser.");
      }
    };

    recognizer.onresult = event => {
      if (!active || pausedRef.current) return;
      let addedFinal = false;
      let nextInterim = "";
      let gotAnyText = false;
      for (let i = event.resultIndex ?? 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript?.trim();
        if (!transcript) continue;
        gotAnyText = true;
        if (result.isFinal) {
          finalBuffer = `${finalBuffer} ${transcript}`.trim();
          addedFinal = true;
        } else {
          nextInterim = `${nextInterim} ${transcript}`.trim();
        }
      }
      if (!gotAnyText) {
        emptyResults += 1;
        if (emptyResults >= 2) switchToServerFallback("Browser speech recognition returned empty text.");
        return;
      }
      emptyResults = 0;
      networkErrors = 0;
      interimBuffer = nextInterim;
      if (finalBuffer || interimBuffer) {
        latestSpeaking.current?.(true);
        scheduleFlush(addedFinal && !interimBuffer ? END_OF_SPEECH_PAUSE_MS : INTERIM_FALLBACK_PAUSE_MS);
      }
    };

    recognizer.onerror = event => {
      if (!active || event.error === "aborted" || event.error === "no-speech") return;
      if (event.error === "network" || event.error === "audio-capture") {
        networkErrors += 1;
        if (networkErrors >= 2) switchToServerFallback("Switching to server voice listening.");
        return;
      }
      switchToServerFallback("Bot listening is unavailable in this browser. Friends can still hear you.");
    };

    recognizer.onend = () => {
      if (finalBuffer || interimBuffer) flush();
      if (active && !pausedRef.current) restart = window.setTimeout(start, 300);
    };

    start();

    return () => {
      active = false;
      clearFlush();
      window.clearTimeout(restart);
      finalBuffer = "";
      interimBuffer = "";
      latestSpeaking.current?.(false);
      try { recognizer.abort(); } catch { /* Already stopped. */ }
    };
  }, [Recognition, enabled, locale, paused, track, useWhisperFallback]);

  // Path B: Universal 16kHz PCM WAV Pre-Roll Ring Buffer -> Workers AI Whisper fallback + Barge-in detector.
  // Stays lightweight and runs whenever Whisper fallback is active OR to detect deliberate user barge-in while a bot talks.
  useEffect(() => {
    const needAudioPump = enabled && Boolean(track) && (useWhisperFallback || Boolean(onBargeIn));
    if (!needAudioPump || !track) {
      if (useWhisperFallback) latestSpeaking.current?.(false);
      return;
    }
    const AudioCtx = (globalThis as typeof globalThis & { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      if (useWhisperFallback) setVoiceError("Bot listening is unavailable in this browser. Friends can still hear you.");
      return;
    }

    let active = true;
    let ctx: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let processor: ScriptProcessorNode | undefined;
    let silentGain: GainNode | undefined;

    const stream = new MediaStream([track]);
    let preRoll: Float32Array[] = [];
    let preRollSamples = 0;
    const maxPreRollSamples = Math.round((TARGET_SAMPLE_RATE * PREROLL_MS) / 1000);

    let capturing = false;
    let capturedChunks: Float32Array[] = [];
    let loudFrames = 0;
    let lastLoudChunkIndex = 0;
    let speechStartedAt = 0;
    let lastLoudAt = 0;
    let transcribing = false;
    let bargeInStreak = 0;

    try {
      ctx = new AudioCtx();
      if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
      source = ctx.createMediaStreamSource(stream);
      processor = ctx.createScriptProcessor(2048, 1, 1);
      silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);
    } catch {
      if (useWhisperFallback) setVoiceError("Could not start voice listening on this device.");
      return;
    }

    const inputSampleRate = ctx.sampleRate || 48_000;

    const resetCapture = () => {
      capturing = false;
      capturedChunks = [];
      loudFrames = 0;
      lastLoudChunkIndex = 0;
      latestSpeaking.current?.(false);
    };

    const flushClip = () => {
      // Trim trailing dead-air frames (keep ~85ms natural tail) so WAV uploads stay small and STT decodes faster.
      const trimmedChunks = capturedChunks.slice(0, Math.min(capturedChunks.length, lastLoudChunkIndex + 3));
      const validFrames = loudFrames;
      resetCapture();
      if (!active || pausedRef.current || !useWhisperFallback || !latestTranscribe.current) return;
      if (validFrames < VAD_MIN_LOUD_FRAMES || !trimmedChunks.length) return;
      const base64 = encodePcmWavBase64(trimmedChunks, TARGET_SAMPLE_RATE);
      if (base64.length < 700 || base64.length > 335_000) return;
      transcribing = true;
      void latestTranscribe.current(base64, locale)
        .then(result => {
          if (active && !pausedRef.current && result?.text) {
            latest.current(result.text, result.language);
          }
        })
        .catch(() => undefined)
        .finally(() => { transcribing = false; });
    };

    processor.onaudioprocess = event => {
      if (!active || track.readyState !== "live") return;
      const channel = event.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < channel.length; i += 1) {
        const s = channel[i] ?? 0;
        sum += s * s;
      }
      const rms = Math.sqrt(sum / channel.length);
      const now = Date.now();

      // Always keep a tiny 480ms pre-roll ring buffer so the first syllable of "Hello" or a barge-in is never clipped!
      const pcm16k = downsampleTo16k(channel, inputSampleRate);
      preRoll.push(pcm16k);
      preRollSamples += pcm16k.length;
      while (preRollSamples > maxPreRollSamples && preRoll.length > 1) {
        const dropped = preRoll.shift();
        if (dropped) preRollSamples -= dropped.length;
      }

      // If a bot is speaking (paused), never record bot echo — only watch for sustained loud human barge-in!
      if (pausedRef.current) {
        if (capturing) resetCapture();
        if (rms >= BARGE_IN_RMS) {
          bargeInStreak += 1;
          if (bargeInStreak >= BARGE_IN_FRAMES) {
            bargeInStreak = 0;
            latestBargeIn.current?.();
          }
        } else {
          bargeInStreak = 0;
        }
        return;
      }
      bargeInStreak = 0;

      if (!useWhisperFallback) return;

      if (!capturing) {
        if (!transcribing && rms >= VAD_START_RMS) {
          capturing = true;
          capturedChunks = [...preRoll];
          loudFrames = 1;
          lastLoudChunkIndex = capturedChunks.length - 1;
          speechStartedAt = now;
          lastLoudAt = now;
          latestSpeaking.current?.(true);
        }
      } else {
        capturedChunks.push(pcm16k);
        if (rms >= VAD_KEEP_RMS) {
          loudFrames += 1;
          lastLoudChunkIndex = capturedChunks.length - 1;
          lastLoudAt = now;
        }
        if (now - lastLoudAt >= VAD_SILENCE_STOP_MS || now - speechStartedAt >= VAD_MAX_CLIP_MS) {
          flushClip();
        }
      }
    };

    return () => {
      active = false;
      resetCapture();
      preRoll = [];
      preRollSamples = 0;
      if (processor) processor.onaudioprocess = null;
      try { source?.disconnect(); } catch { /* Ignore. */ }
      try { processor?.disconnect(); } catch { /* Ignore. */ }
      try { silentGain?.disconnect(); } catch { /* Ignore. */ }
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
    };
  }, [enabled, locale, onBargeIn, track, useWhisperFallback]);

  return { canRecognize: Boolean(Recognition || onTranscribe), voiceError };
}
