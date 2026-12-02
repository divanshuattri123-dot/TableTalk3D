import { useEffect, useRef, useState } from "react";

const END_OF_SPEECH_PAUSE_MS = 650;
const INTERIM_FALLBACK_PAUSE_MS = 1_300;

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

export function useBotCalls(
  track: MediaStreamTrack | undefined,
  enabled: boolean,
  paused: boolean,
  locale: string,
  onWords: (words: string) => void,
  onSpeakingChange?: (speaking: boolean) => void,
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
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const [voiceError, setVoiceError] = useState<string>();

  useEffect(() => {
    setVoiceError(undefined);
    if (!enabled || paused || !track || !Recognition) {
      latestSpeaking.current?.(false);
      return;
    }
    const recognizer = new Recognition();
    let active = true;
    let restart: number | undefined;
    let flushTimer: number | undefined;
    let finalBuffer = "";
    let interimBuffer = "";
    let useTrackArg = true;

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

    const start = () => {
      if (!active || pausedRef.current || track.readyState !== "live") return;
      try {
        if (useTrackArg) {
          // Newer Chromium builds reuse the already-permitted room microphone track directly.
          recognizer.start(track);
        } else {
          recognizer.start();
        }
      } catch {
        if (useTrackArg) {
          // Safari, older Chromium, and Android WebView throw when start() receives a track argument.
          useTrackArg = false;
          try {
            recognizer.start();
            return;
          } catch {
            // Fall through to non-fatal error state; WebRTC room audio continues uninterrupted.
          }
        }
        active = false;
        setVoiceError("Hands-free bot speech recognition is unavailable in this browser.");
      }
    };

    recognizer.onresult = event => {
      if (!active || pausedRef.current) return;
      let addedFinal = false;
      let nextInterim = "";
      for (let i = event.resultIndex ?? 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript?.trim();
        if (!transcript) continue;
        if (result.isFinal) {
          finalBuffer = `${finalBuffer} ${transcript}`.trim();
          addedFinal = true;
        } else {
          nextInterim = `${nextInterim} ${transcript}`.trim();
        }
      }
      interimBuffer = nextInterim;
      if (finalBuffer || interimBuffer) {
        latestSpeaking.current?.(true);
        // Wait for a natural pause so bots never interrupt mid-sentence.
        scheduleFlush(addedFinal && !interimBuffer ? END_OF_SPEECH_PAUSE_MS : INTERIM_FALLBACK_PAUSE_MS);
      }
    };

    recognizer.onerror = event => {
      if (!active || event.error === "aborted" || event.error === "no-speech") return;
      if (event.error === "network" || event.error === "audio-capture") {
        // Transient recognition hiccup — allow onend to retry calmly.
        return;
      }
      active = false;
      latestSpeaking.current?.(false);
      setVoiceError("Bot listening is unavailable in this browser or language. Friends can still hear you.");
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
  }, [Recognition, enabled, locale, paused, track]);

  return { canRecognize: Boolean(Recognition), voiceError };
}
