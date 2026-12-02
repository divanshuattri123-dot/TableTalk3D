import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { botCharacter } from "../engine/botCharacters";
import type { Player } from "../engine/types";
import type { useRoomVoice } from "../network/useRoomVoice";
import { roomAddress } from "../network/address";
import { hindiText, hinglishHindiCue } from "../network/protocol";
import type { BotChatEntry, BotChatLanguage } from "../network/protocol";
import { createBotUtterance, hasHindiCapableVoice, playBotMicroCue, warmBotSpeech } from "./botVoice";
import type { VoiceSelectionMode } from "./botVoice";
import { isLikelyBotEcho, resolveVoiceTarget } from "./voiceAddress";
import type { ActiveVoiceExchange } from "./voiceAddress";
import { useBotCalls } from "./useBotCalls";
import type { TranscribeAudio } from "./useBotCalls";
import "./botConversation.css";

interface VoiceChannelProps {
  players: readonly Player[];
  localId: string;
  activePlayerId?: string;
  botLanguage?: "auto" | "en-IN" | "hi-IN";
  connected: boolean;
  botsAvailable: boolean;
  voice: ReturnType<typeof useRoomVoice>;
  entries: readonly BotChatEntry[];
  pending: boolean;
  error?: string;
  onSend: (botId: string, question: string, language?: BotChatLanguage) => boolean;
  onTranscribe?: TranscribeAudio;
}

interface QueuedSpeech {
  id: string;
  botId: string;
  text: string;
  language: BotChatLanguage;
  tone: BotChatEntry["tone"];
  microCue?: BotChatEntry["microCue"];
  audioUrl?: string;
  priority: boolean;
}

const POST_SPEECH_COOLDOWN_MS = 260;
const REMOTE_SPEECH_DEFER_MS = 1_800;
const ECHO_MEMORY_MS = 12_000;
const DUPLICATE_UTTERANCE_MS = 4_500;
const NOTICE_AUTOHIDE_MS = 5_500;
// Tiny valid 1-sample silent WAV data URI used inside user gestures to unlock persistent HTMLAudioElement on mobile Safari/Chrome.
const SILENT_UNLOCK_WAV = "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

function serverAudioOrigin(): string {
  if (typeof window === "undefined") return "";
  const { host, protocol } = roomAddress(import.meta.env.VITE_PARTYKIT_HOST, window.location, import.meta.env.DEV);
  return `${protocol === "wss" ? "https" : "http"}://${host}`;
}

function defaultRecognitionLocale(): BotChatLanguage {
  return navigator.language.toLowerCase().startsWith("hi") ? "hi-IN" : "en-IN";
}

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg className="voice-hud-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4.5 9.2h3.1l4.3-3.6c.5-.4 1.3-.1 1.3.6v11.6c0 .7-.8 1-1.3.6l-4.3-3.6H4.5c-.8 0-1.5-.7-1.5-1.5v-2.6c0-.8.7-1.5 1.5-1.5Z"
        fill="currentColor"
      />
      {!muted && (
        <>
          <path
            d="M16.1 8.8a4.7 4.7 0 0 1 0 6.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M18.6 6.1a8.5 8.5 0 0 1 0 11.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            opacity="0.82"
          />
        </>
      )}
      {muted && (
        <>
          <line x1="4.2" y1="4.2" x2="19.8" y2="19.8" className="voice-slash-knockout" strokeWidth="4.2" strokeLinecap="round" />
          <line x1="4.2" y1="4.2" x2="19.8" y2="19.8" className="voice-slash-stroke" strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

function MicIcon({ muted }: { muted: boolean }) {
  return (
    <svg className="voice-hud-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="8.8" y="3.2" width="6.4" height="10.4" rx="3.2" fill="currentColor" />
      <path
        d="M6 10.8a6 6 0 0 0 12 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M12 16.8v3.5M9 20.3h6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {muted && (
        <>
          <line x1="4.2" y1="4.2" x2="19.8" y2="19.8" className="voice-slash-knockout" strokeWidth="4.2" strokeLinecap="round" />
          <line x1="4.2" y1="4.2" x2="19.8" y2="19.8" className="voice-slash-stroke" strokeWidth="2.2" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function VoiceChannel({
  players,
  localId,
  activePlayerId,
  botLanguage = "auto",
  connected,
  botsAvailable,
  voice,
  entries,
  pending,
  error,
  onSend,
  onTranscribe,
}: VoiceChannelProps) {
  const bots = useMemo(() => players.filter(player => player.bot && !player.bankrupt), [players]);
  const humanNames = useMemo(
    () => players.filter(player => !player.bot && player.id !== localId).map(player => player.name),
    [players, localId]
  );
  const soloWithBots = humanNames.length === 0 && bots.length > 0;
  const shownMicHintRef = useRef(false);
  const voiceMode: VoiceSelectionMode = botLanguage === "en-IN" ? "locked" : "bilingual";

  const [botSpeaking, setBotSpeaking] = useState(false);
  const [botAudioBlocked, setBotAudioBlocked] = useState(false);
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [recognitionCooldown, setRecognitionCooldown] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [transientNotice, setTransientNotice] = useState<string>();
  const [preferredLanguage, setPreferredLanguage] = useState<BotChatLanguage>(() =>
    botLanguage === "hi-IN" || botLanguage === "en-IN" ? botLanguage : defaultRecognitionLocale()
  );

  useEffect(() => {
    if (botLanguage === "hi-IN" || botLanguage === "en-IN") {
      setPreferredLanguage(botLanguage);
    }
  }, [botLanguage]);

  const activeExchangeRef = useRef<ActiveVoiceExchange | undefined>(undefined);
  const speechQueueRef = useRef<QueuedSpeech[]>([]);
  const blockedSpeechRef = useRef<QueuedSpeech | undefined>(undefined);
  const speakingRef = useRef(false);
  const userSpeakingRef = useRef(false);
  const remoteSpeakingRef = useRef(voice.remoteSpeaking);
  const speakerOnRef = useRef(voice.speakerOn);
  const seenEntriesRef = useRef(new Set<string>(entries.map(entry => entry.requestId)));
  const recentBotSpeechRef = useRef<Array<{ text: string; at: number }>>([]);
  const lastSpokenRequestRef = useRef<{ key: string; at: number } | undefined>(undefined);
  const deferTimerRef = useRef<number | undefined>(undefined);
  const safetyTimerRef = useRef<number | undefined>(undefined);
  const startWatchdogRef = useRef<number | undefined>(undefined);
  const cooldownTimerRef = useRef<number | undefined>(undefined);
  const noticeTimerRef = useRef<number | undefined>(undefined);
  const botAudioRef = useRef<HTMLAudioElement | undefined>(undefined);
  const audioUnlockedRef = useRef(false);
  const playbackEpochRef = useRef(0);

  remoteSpeakingRef.current = voice.remoteSpeaking;
  speakerOnRef.current = voice.speakerOn;
  userSpeakingRef.current = userSpeaking;

  const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

  const stopAudioElement = useCallback(() => {
    const audio = botAudioRef.current;
    if (!audio) return;
    audio.onplaying = null;
    audio.onended = null;
    audio.onerror = null;
    try {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    } catch { /* Ignore media element cleanup errors. */ }
  }, []);

  const unlockBotAudio = useCallback(() => {
    if (typeof window === "undefined" || typeof Audio === "undefined") return;
    if (!botAudioRef.current) {
      const el = new Audio();
      el.setAttribute("playsinline", "");
      el.preload = "none";
      botAudioRef.current = el;
    }
    if (audioUnlockedRef.current || speakingRef.current) return;
    audioUnlockedRef.current = true;
    try {
      const el = botAudioRef.current;
      el.src = SILENT_UNLOCK_WAV;
      el.volume = 0;
      void el.play().then(() => {
        if (!speakingRef.current) {
          el.pause();
          el.volume = 1;
        }
      }).catch(() => {
        audioUnlockedRef.current = false;
      });
    } catch {
      audioUnlockedRef.current = false;
    }
  }, []);

  // Warm up browser voices early so Chrome/Edge online neural voices are ready before the first bot line.
  useEffect(() => {
    if (!canSpeak) return;
    window.speechSynthesis.getVoices();
    const warm = () => { window.speechSynthesis.getVoices(); };
    window.speechSynthesis.addEventListener?.("voiceschanged", warm);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", warm);
    };
  }, [canSpeak]);

  const showNotice = useCallback((message: string | undefined) => {
    window.clearTimeout(noticeTimerRef.current);
    setTransientNotice(message);
    if (message) {
      noticeTimerRef.current = window.setTimeout(() => setTransientNotice(undefined), NOTICE_AUTOHIDE_MS);
    }
  }, []);

  useEffect(() => {
    if (voice.error) showNotice(voice.error);
  }, [showNotice, voice.error]);

  const stopBotSpeech = useCallback(() => {
    playbackEpochRef.current += 1;
    window.clearTimeout(deferTimerRef.current);
    window.clearTimeout(safetyTimerRef.current);
    window.clearTimeout(startWatchdogRef.current);
    window.clearTimeout(cooldownTimerRef.current);
    speechQueueRef.current = [];
    blockedSpeechRef.current = undefined;
    setBotAudioBlocked(false);
    speakingRef.current = false;
    setBotSpeaking(false);
    setRecognitionCooldown(false);
    stopAudioElement();
    if (canSpeak) {
      try { window.speechSynthesis.cancel(); } catch { /* Ignore synth cancel errors. */ }
    }
  }, [canSpeak, stopAudioElement]);

  const flushSpeechQueue = useCallback((waitedMs = 0) => {
    if (!speakerOnRef.current || speakingRef.current || blockedSpeechRef.current) return;
    const next = speechQueueRef.current[0];
    if (!next) return;
    // Defer briefly if a friend or the local player is actively talking so bots don't interrupt.
    if ((remoteSpeakingRef.current || userSpeakingRef.current) && waitedMs < REMOTE_SPEECH_DEFER_MS) {
      window.clearTimeout(deferTimerRef.current);
      deferTimerRef.current = window.setTimeout(() => flushSpeechQueue(waitedMs + 180), 180);
      return;
    }

    speechQueueRef.current.shift();
    speakingRef.current = true;
    const epoch = ++playbackEpochRef.current;
    setBotSpeaking(true);
    setRecognitionCooldown(true);
    window.clearTimeout(cooldownTimerRef.current);

    const now = Date.now();
    recentBotSpeechRef.current = [
      ...recentBotSpeechRef.current.filter(item => now - item.at < ECHO_MEMORY_MS),
      { text: next.text, at: now },
    ];

    let browserSpeechActive = false;
    let autoplayBlocked = false;
    const finish = () => {
      if (epoch !== playbackEpochRef.current) return;
      window.clearTimeout(safetyTimerRef.current);
      window.clearTimeout(startWatchdogRef.current);
      if (!speakingRef.current) return;
      speakingRef.current = false;
      stopAudioElement();
      if (browserSpeechActive) {
        browserSpeechActive = false;
        try { window.speechSynthesis.cancel(); } catch { /* Ignore. */ }
      }
      setBotSpeaking(false);
      // Record end-of-speech timestamp for echo rejection so long replies stay protected after finishing.
      const finishedAt = Date.now();
      recentBotSpeechRef.current = [
        ...recentBotSpeechRef.current.filter(item => finishedAt - item.at < ECHO_MEMORY_MS && item.text !== next.text),
        { text: next.text, at: finishedAt },
      ];
      // Refresh follow-up window from when the bot finished speaking so players have plenty of time to reply.
      if (activeExchangeRef.current?.botId === next.botId) {
        activeExchangeRef.current = { ...activeExchangeRef.current, updatedAt: finishedAt };
      }
      if (speechQueueRef.current.length > 0 && speakerOnRef.current) {
        flushSpeechQueue(0);
      } else {
        window.clearTimeout(cooldownTimerRef.current);
        cooldownTimerRef.current = window.setTimeout(() => setRecognitionCooldown(false), POST_SPEECH_COOLDOWN_MS);
      }
    };

    const failBrowserSpeech = (speechBlocked = false) => {
      if (epoch !== playbackEpochRef.current) return;
      if (autoplayBlocked || speechBlocked) {
        blockedSpeechRef.current = next;
        setBotAudioBlocked(true);
      } else if (next.language === "hi-IN") {
        showNotice("Hindi voice playback is unavailable on this device.");
      }
      finish();
    };

    const launchBrowserSpeech = () => {
      if (epoch !== playbackEpochRef.current || !speakingRef.current || !speakerOnRef.current) return;
      if (!canSpeak) { failBrowserSpeech(); return; }
      const availableVoices = window.speechSynthesis.getVoices();
      if (next.language === "hi-IN" && availableVoices.length && !hasHindiCapableVoice(availableVoices)) {
        failBrowserSpeech();
        return;
      }
      let started = false;
      let retried = false;
      let activeUtterance: SpeechSynthesisUtterance | undefined;

      const launchUtterance = () => {
        if (epoch !== playbackEpochRef.current || !speakingRef.current || !speakerOnRef.current) return;
        const utterance = createBotUtterance(next.text, next.botId, next.language, next.tone, voiceMode);
        activeUtterance = utterance;
        utterance.onstart = () => {
          if (utterance !== activeUtterance || epoch !== playbackEpochRef.current) return;
          started = true;
          window.clearTimeout(startWatchdogRef.current);
        };
        utterance.onend = () => {
          if (utterance !== activeUtterance || epoch !== playbackEpochRef.current) return;
          browserSpeechActive = false;
          finish();
        };
        utterance.onerror = event => {
          if (utterance !== activeUtterance || epoch !== playbackEpochRef.current) return;
          browserSpeechActive = false;
          failBrowserSpeech(event.error === "not-allowed");
        };
        // Cloud neural voices (Edge/Chrome) occasionally stall silently before onstart; retry once quickly after 1.8s.
        window.clearTimeout(startWatchdogRef.current);
        startWatchdogRef.current = window.setTimeout(() => {
          if (started || utterance !== activeUtterance || epoch !== playbackEpochRef.current || !speakingRef.current || !speakerOnRef.current) return;
          if (!retried) {
            retried = true;
            activeUtterance = undefined;
            try { window.speechSynthesis.cancel(); } catch { /* Ignore. */ }
            window.setTimeout(launchUtterance, 60);
          } else {
            failBrowserSpeech();
          }
        }, 1_800);
        browserSpeechActive = true;
        window.speechSynthesis.speak(utterance);
      };

      // Avoid Chromium's cancel()+speak() same-tick bug where cancel() silently aborts the newly queued utterance.
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
        window.setTimeout(launchUtterance, 50);
      } else {
        launchUtterance();
      }
    };

    try {
      if (next.microCue) playBotMicroCue(next.microCue);
      const maxWait = Math.max(8_500, next.text.length * 145);
      safetyTimerRef.current = window.setTimeout(finish, maxWait);

      // Primary path: play real streaming studio neural audio (Deepgram Aura-2 / Gemini 2.5 Flash TTS) via HTMLAudioElement.
      if (next.audioUrl && typeof Audio !== "undefined") {
        if (!botAudioRef.current) {
          const el = new Audio();
          el.setAttribute("playsinline", "");
          el.preload = "none";
          botAudioRef.current = el;
        }
        const audio = botAudioRef.current;
        let audioStarted = false;
        let fellBack = false;
        const fallbackToBrowser = () => {
          if (fellBack || epoch !== playbackEpochRef.current) return;
          fellBack = true;
          window.clearTimeout(startWatchdogRef.current);
          stopAudioElement();
          launchBrowserSpeech();
        };

        audio.onplaying = () => {
          if (epoch !== playbackEpochRef.current) return;
          audioStarted = true;
          window.clearTimeout(startWatchdogRef.current);
        };
        audio.onended = () => {
          if (epoch !== playbackEpochRef.current) return;
          stopAudioElement();
          finish();
        };
        audio.onerror = () => {
          if (!audioStarted) fallbackToBrowser();
          else {
            stopAudioElement();
            finish();
          }
        };

        window.clearTimeout(startWatchdogRef.current);
        startWatchdogRef.current = window.setTimeout(() => {
          if (!audioStarted && epoch === playbackEpochRef.current) fallbackToBrowser();
        }, 2_400);

        audio.volume = 1;
        audio.src = next.audioUrl;
        void audio.play().catch((playError: unknown) => {
          if (!audioStarted && epoch === playbackEpochRef.current) {
            autoplayBlocked = playError instanceof DOMException && playError.name === "NotAllowedError";
            fallbackToBrowser();
          }
        });
        return;
      }

      launchBrowserSpeech();
    } catch {
      finish();
    }
  }, [canSpeak, showNotice, stopAudioElement, voiceMode]);

  // Allow natural human interruption (barge-in): cuts off the bot cleanly mid-sentence without losing echo protection.
  const handleBargeIn = useCallback(() => {
    if (!speakingRef.current) return false;
    playbackEpochRef.current += 1;
    window.clearTimeout(deferTimerRef.current);
    window.clearTimeout(safetyTimerRef.current);
    window.clearTimeout(startWatchdogRef.current);
    window.clearTimeout(cooldownTimerRef.current);
    speechQueueRef.current = [];
    speakingRef.current = false;
    setBotSpeaking(false);
    setRecognitionCooldown(false);
    const recentSpeech = recentBotSpeechRef.current.at(-1);
    if (recentSpeech) recentSpeech.at = Date.now();
    if (activeExchangeRef.current) {
      activeExchangeRef.current = { ...activeExchangeRef.current, updatedAt: Date.now() };
    }
    stopAudioElement();
    if (canSpeak) {
      try { window.speechSynthesis.cancel(); } catch { /* Ignore. */ }
    }
    return true;
  }, [canSpeak, stopAudioElement]);

  // Immediately stop bot speech when the speaker toggle is turned off.
  useEffect(() => {
    if (!voice.speakerOn) stopBotSpeech();
  }, [stopBotSpeech, voice.speakerOn]);

  // Clean up all timers and active speech when leaving the table.
  useEffect(() => () => {
    window.clearTimeout(noticeTimerRef.current);
    stopBotSpeech();
  }, [stopBotSpeech]);

  // Process newly arrived bot replies & game reactions.
  useEffect(() => {
    const newEntries = entries.filter(entry => !seenEntriesRef.current.has(entry.requestId));
    if (!newEntries.length) return;

    for (const entry of newEntries) {
      seenEntriesRef.current.add(entry.requestId);
      const isDirectReply = Boolean(entry.question);
      const wantsHindi = botLanguage === "hi-IN"
        ? Boolean(entry.commentHi || entry.language === "hi-IN" || entry.audioLanguage === "hi-IN" || hindiText(entry.reply))
        : botLanguage === "en-IN"
          ? false
          : entry.commentHi
            ? preferredLanguage === "hi-IN"
            : hindiText(entry.reply) || entry.language === "hi-IN";
      const useHindi = wantsHindi;
      const spokenText = (useHindi && entry.commentHi ? entry.commentHi : entry.reply).trim();
      const spokenLang: BotChatLanguage = useHindi ? "hi-IN" : "en-IN";

      // Track active conversational exchange when this player spoke to the bot OR the bot countered/answered their trade.
      if (entry.playerId === localId || entry.targetPlayerId === localId) {
        activeExchangeRef.current = {
          botId: entry.botId,
          updatedAt: Date.now(),
          language: spokenLang,
        };
      }

      const name = botCharacter(entry.botId).name;
      setAnnouncement(`${name} says: ${spokenText}`);

      if (!voice.speakerOn || !spokenText) continue;

      // Direct conversation replies jump ahead of stale unplayed board commentary so banter stays snappy.
      if (isDirectReply) {
        speechQueueRef.current = speechQueueRef.current.filter(item => item.priority);
      } else if (speechQueueRef.current.length >= 2) {
        continue;
      }

      const usingAlternateHindi = useHindi && Boolean(entry.commentHi && spokenText !== entry.reply.trim());
      const primaryLanguage = entry.audioLanguage ?? entry.language ?? (hindiText(entry.reply) ? "hi-IN" : "en-IN");
      const audioPath = usingAlternateHindi ? entry.audioPathHi : primaryLanguage === spokenLang ? entry.audioPath : undefined;
      const audioDataUrl = !usingAlternateHindi && primaryLanguage === spokenLang ? entry.audioDataUrl : undefined;
      const audioUrl = audioDataUrl ?? (audioPath ? `${serverAudioOrigin()}${audioPath}` : undefined);

      speechQueueRef.current.push({
        id: entry.requestId,
        botId: entry.botId,
        text: spokenText,
        language: spokenLang,
        tone: entry.tone,
        microCue: entry.microCue,
        audioUrl,
        priority: isDirectReply || entry.eventKind === "trade" || entry.eventKind === "win" || entry.eventKind === "auction",
      });
    }

    flushSpeechQueue(0);
  }, [botLanguage, entries, flushSpeechQueue, localId, preferredLanguage, voice.speakerOn]);

  const handleRecognizedWords = useCallback((words: string, detectedLanguage?: BotChatLanguage) => {
    if (!connected || !botsAvailable || pending || !bots.length) return;
    const now = Date.now();
    const recentTexts = recentBotSpeechRef.current
      .filter(item => now - item.at < ECHO_MEMORY_MS)
      .map(item => item.text);
    if (isLikelyBotEcho(words, recentTexts)) return;

    const normalizedKey = words.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
    if (
      lastSpokenRequestRef.current
      && lastSpokenRequestRef.current.key === normalizedKey
      && now - lastSpokenRequestRef.current.at < DUPLICATE_UTTERANCE_MS
    ) {
      return;
    }

    const match = resolveVoiceTarget(words, bots, activeExchangeRef.current, humanNames, now, {
      soloWithBots,
      preferredBotId: activePlayerId,
    });
    if (!match) return;

    const wantsHindi = botLanguage === "hi-IN"
      ? true
      : botLanguage === "en-IN"
        ? false
        : detectedLanguage === "hi-IN"
          || hinglishHindiCue(words)
          || (match.isFollowUp && activeExchangeRef.current?.language === "hi-IN" && !/^[a-z0-9\s.,!?'"₹-]+$/i.test(words));
    const replyLang: BotChatLanguage = wantsHindi ? "hi-IN" : "en-IN";
    if (botLanguage === "auto") setPreferredLanguage(replyLang);
    lastSpokenRequestRef.current = { key: normalizedKey, at: now };

    if (onSend(match.botId, words, replyLang)) {
      activeExchangeRef.current = {
        botId: match.botId,
        updatedAt: now,
        language: replyLang,
      };
    }
  }, [activePlayerId, botLanguage, bots, botsAvailable, connected, humanNames, onSend, pending, soloWithBots]);

  const recognitionEnabled = connected && botsAvailable && voice.micOn && bots.length > 0;
  const recognitionPaused = botSpeaking || recognitionCooldown;

  const { voiceError } = useBotCalls(
    voice.track,
    recognitionEnabled,
    recognitionPaused,
    preferredLanguage,
    handleRecognizedWords,
    setUserSpeaking,
    onTranscribe,
    handleBargeIn,
  );

  // Brief non-blocking tip the first time the player turns their mic on so they know how to call bots.
  useEffect(() => {
    if (!voice.micOn || shownMicHintRef.current || !bots.length || voice.error) return;
    shownMicHintRef.current = true;
    const names = bots.slice(0, 3).map(bot => botCharacter(bot.id).name);
    const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0];
    showNotice(soloWithBots ? `Mic live — say “Hello” or call ${list}` : `Mic live — call ${list} by name`);
  }, [bots, showNotice, soloWithBots, voice.error, voice.micOn]);

  // Only surface unexpected recognition errors if mic is active and not already showing a mic permission error.
  useEffect(() => {
    if (voiceError && voice.micOn && !voice.error) showNotice(voiceError);
  }, [showNotice, voice.error, voice.micOn, voiceError]);

  const audioBlocked = voice.audioBlocked || botAudioBlocked;
  const onSpeakerTap = () => {
    if (voice.speakerOn && audioBlocked) {
      voice.enableAudio();
      unlockBotAudio();
      if (canSpeak) warmBotSpeech(preferredLanguage, voiceMode);
      if (blockedSpeechRef.current) {
        speechQueueRef.current.unshift(blockedSpeechRef.current);
        blockedSpeechRef.current = undefined;
        setBotAudioBlocked(false);
        flushSpeechQueue(0);
      }
      showNotice(undefined);
      setAnnouncement("Table audio unlocked");
      return;
    }
    const next = !voice.speakerOn;
    voice.toggleSpeaker();
    if (next) {
      unlockBotAudio();
      if (canSpeak) {
        // Unlock and pre-warm speech synthesis within the user tap gesture so fallback starts immediately.
        window.speechSynthesis.getVoices();
        warmBotSpeech(preferredLanguage, voiceMode);
      }
    }
    setAnnouncement(next ? "Speaker on. Friends and AI players are audible." : "Speaker off. Friends and AI players are muted.");
  };

  const onMicTap = () => {
    const next = !voice.micOn;
    voice.clearError();
    showNotice(undefined);
    if (next && voice.speakerOn) {
      unlockBotAudio();
      if (canSpeak) warmBotSpeech(preferredLanguage, voiceMode);
    }
    voice.toggleMic();
    setAnnouncement(next ? "Turning microphone on" : "Microphone muted");
  };

  const speakerActive = voice.speakerOn;
  const speakerLive = speakerActive && (voice.remoteSpeaking || botSpeaking);
  const micActive = voice.micOn;
  const micLive = micActive && (voice.localSpeaking || userSpeaking);
  const activeNotice = transientNotice ?? (error && !/already answered|answering/i.test(error) ? error : undefined);

  const speakerLabel = audioBlocked && speakerActive
    ? "Tap to unlock table audio from friends and AI players"
    : speakerActive
      ? "Speaker on. Tap to mute friends and AI players."
      : "Speaker off. Tap to hear friends and AI players.";

  const micLabel = voice.micBusy
    ? "Requesting microphone access"
    : micActive
      ? "Microphone on. Tap to mute."
      : "Microphone off. Tap to speak to friends and AI players.";

  return (
    <aside className="voice-channel-dock" aria-label="Team audio controls">
      <div className="voice-channel-icons" role="group" aria-label="Speaker and microphone">
        <button
          type="button"
          className="voice-hud-btn"
          data-control="speaker"
          data-active={speakerActive}
          data-speaking={speakerLive}
          data-blocked={audioBlocked && speakerActive}
          aria-pressed={speakerActive}
          aria-label={speakerLabel}
          title={speakerLabel}
          onClick={onSpeakerTap}
        >
          <SpeakerIcon muted={!speakerActive} />
          {audioBlocked && speakerActive && <span className="voice-unlock-dot" aria-hidden="true" />}
        </button>

        <button
          type="button"
          className="voice-hud-btn"
          data-control="mic"
          data-active={micActive}
          data-busy={voice.micBusy}
          data-speaking={micLive}
          aria-pressed={micActive}
          aria-label={micLabel}
          title={micLabel}
          disabled={!connected && !micActive}
          onClick={onMicTap}
        >
          <MicIcon muted={!micActive} />
        </button>
      </div>

      {activeNotice && (
        <button
          type="button"
          className="voice-channel-toast"
          data-tone={activeNotice.startsWith("Mic live") ? "info" : "warn"}
          role="status"
          aria-live="polite"
          onClick={() => {
            voice.clearError();
            showNotice(undefined);
          }}
        >
          {activeNotice}
        </button>
      )}

      <span className="sr-only" role="status" aria-live="polite">{announcement}</span>
    </aside>
  );
}

export { VoiceChannel as BotConversation };
