import { useEffect, useRef, useState } from "react";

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

export function useBotCalls(track: MediaStreamTrack | undefined, enabled: boolean, locale: string, onWords: (words: string) => void) {
  const browser = window as Window & {
    SpeechRecognition?: new () => VoiceRecognition;
    webkitSpeechRecognition?: new () => VoiceRecognition;
  };
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const latest = useRef(onWords);
  latest.current = onWords;
  const [voiceError, setVoiceError] = useState<string>();

  useEffect(() => {
    setVoiceError(undefined);
    if (!enabled || !track || !Recognition) return;
    const recognizer = new Recognition();
    let active = true, restart: number | undefined;
    recognizer.lang = locale;
    recognizer.continuous = true;
    recognizer.interimResults = false;

    const start = () => {
      if (!active || track.readyState !== "live") return;
      try {
        // Browsers with track input reuse the already-permitted room microphone.
        recognizer.start(track);
      } catch {
        active = false;
        setVoiceError("This browser could not listen for bot names. You can still use room voice and type to the bots.");
      }
    };
    recognizer.onresult = event => {
      const words = Array.from(event.results).slice(event.resultIndex ?? 0)
        .filter(result => result.isFinal).map(result => result[0]?.transcript.trim()).filter(Boolean).join(" ");
      if (active && words) latest.current(words);
    };
    recognizer.onerror = event => {
      if (!active || event.error === "aborted" || event.error === "no-speech") return;
      active = false;
      setVoiceError("Bot name detection is unavailable in this browser or language. Room voice still works.");
    };
    recognizer.onend = () => {
      if (active) restart = window.setTimeout(start, 300);
    };
    start();

    return () => {
      active = false;
      window.clearTimeout(restart);
      recognizer.abort();
    };
  }, [Recognition, enabled, locale, track]);

  return { canRecognize: Boolean(Recognition), voiceError };
}
