import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Player } from "../engine/types";
import { BOT_QUESTION_LIMIT } from "../network/protocol";
import type { BotChatEntry } from "../network/protocol";
import "./botConversation.css";

interface RecognitionResultEvent extends Event {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: Event & { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => BrowserRecognition;

function getRecognition() {
  if (typeof window === "undefined") return undefined;
  const speechWindow = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
}

function recognitionError(code: string) {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed": return "Microphone access is blocked. You can type your question below.";
    case "audio-capture": return "No microphone is available. You can type your question below.";
    case "no-speech": return "No speech was detected. Try the microphone again or type below.";
    default: return "Voice input is unavailable right now. You can type your question below.";
  }
}

interface BotConversationProps {
  open: boolean;
  players: Player[];
  localId: string;
  connected: boolean;
  entries: BotChatEntry[];
  error?: string;
  pending: boolean;
  onClose: () => void;
  onSend: (botId: string, text: string) => boolean;
}

export function BotConversation({ open, players, localId, connected, entries, error, pending, onClose, onSend }: BotConversationProps) {
  const [selectedBot, setSelectedBot] = useState("");
  const [draft, setDraft] = useState("");
  const [micState, setMicState] = useState<"idle" | "listening" | "stopping">("idle");
  const [micError, setMicError] = useState("");
  const [autoSend, setAutoSend] = useState(false);
  const [readReplies, setReadReplies] = useState(false);
  const [unreadReply, setUnreadReply] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const recognition = useRef<BrowserRecognition | null>(null);
  const seen = useRef(new Set(entries.map(entry => entry.requestId)));
  const lastQuestion = useRef("");
  const speechQueued = useRef(false);
  const titleId = useId();
  const bots = players.filter(player => player.bot && !player.bankrupt);
  const bot = bots.find(player => player.id === selectedBot) ?? bots[0];
  const Recognition = getRecognition();
  const canRead = typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;

  useEffect(() => {
    const node = dialog.current;
    if (open && !node?.open) node?.showModal();
    if (!open && node?.open) node.close();
  }, [open]);

  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries, open]);

  useEffect(() => {
    if (!open || !connected || !bot) return;
    return abortRecording;
  }, [open, connected, bot?.id]);

  useEffect(() => {
    if (error && lastQuestion.current) {
      const question = lastQuestion.current;
      setDraft(current => current || question);
      lastQuestion.current = "";
    } else if (!pending) {
      lastQuestion.current = "";
    }
  }, [error, pending]);

  useEffect(() => {
    for (const entry of entries) {
      if (seen.current.has(entry.requestId)) continue;
      seen.current.add(entry.requestId);
      if (!readReplies || !canRead || recognition.current) continue;
      speakReply(entry.reply);
    }
  }, [entries, readReplies, canRead]);

  useEffect(() => () => {
    if (speechQueued.current) window.speechSynthesis.cancel();
  }, []);

  function stopPlayback() {
    if (!speechQueued.current) return;
    window.speechSynthesis.cancel();
    speechQueued.current = false;
  }

  function abortRecording() {
    const capture = recognition.current;
    if (!capture) return;
    recognition.current = null;
    capture.abort();
    setMicState("idle");
  }

  function closeConversation() {
    abortRecording();
    onClose();
  }

  function speakReply(reply: string) {
    const utterance = new SpeechSynthesisUtterance(reply);
    utterance.onstart = () => setUnreadReply("");
    utterance.onerror = event => {
      if (event.error !== "interrupted" && event.error !== "canceled") setUnreadReply(reply);
    };
    window.speechSynthesis.speak(utterance);
    speechQueued.current = true;
  }

  function toggleMicrophone() {
    const capture = recognition.current;
    if (capture) {
      setMicState("stopping");
      try {
        capture.stop();
      } catch {
        abortRecording();
      }
      return;
    }
    if (!Recognition || !bot) return;

    stopPlayback();
    setMicError("");
    let next: BrowserRecognition;
    try {
      next = new Recognition();
    } catch {
      setMicError(recognitionError("unavailable"));
      return;
    }
    const prefix = draft.trim();
    const autoSendRecording = autoSend && !prefix;
    let finalDraft = "";
    next.lang = navigator.language || "en-IN";
    next.continuous = !autoSendRecording;
    next.interimResults = true;
    next.onresult = event => {
      if (recognition.current !== next) return;
      const results = Array.from(event.results);
      const spoken = results.map(result => result[0].transcript.trim()).filter(Boolean);
      finalDraft = results.filter(result => result.isFinal).map(result => result[0].transcript.trim()).filter(Boolean).join(" ").slice(0, BOT_QUESTION_LIMIT);
      setDraft([prefix, ...spoken].filter(Boolean).join(" ").slice(0, BOT_QUESTION_LIMIT));
    };
    next.onerror = event => {
      if (recognition.current !== next) return;
      if (event.error !== "aborted") setMicError(recognitionError(event.error));
      abortRecording();
    };
    next.onend = () => {
      if (recognition.current !== next) return;
      recognition.current = null;
      setMicState("idle");
      if (autoSendRecording && finalDraft) {
        setDraft(finalDraft);
        sendQuestion(bot.id, finalDraft);
      }
    };
    recognition.current = next;
    try {
      next.start();
      setMicState("listening");
    } catch {
      recognition.current = null;
      setMicError(recognitionError("unavailable"));
    }
  }

  function sendQuestion(botId: string, question: string) {
    if (!onSend(botId, question)) return;
    lastQuestion.current = question;
    setDraft("");
    setMicError("");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = draft.trim();
    if (!connected || !bot || pending || recognition.current || !question) return;
    sendQuestion(bot.id, question);
  }

  const playerName = (id: string, fallback: string) => players.find(player => player.id === id)?.name ?? fallback;
  const canAsk = connected && Boolean(bot);
  const micStatus = micState === "listening" ? "Listening and transcribing…" : micState === "stopping" ? "Finishing transcript…" : micError;
  const status = !connected ? "Reconnecting to the room…" : pending ? `${bot?.name ?? "The bot"} is replying…"` :
    Recognition ? micStatus : "Voice input is unavailable in this browser. You can type your question above.";

  return <dialog ref={dialog} className="bot-conversation" aria-labelledby={titleId} onCancel={event => {
    event.preventDefault();
    closeConversation();
  }}>
    <header className="bot-conversation-header">
      <h2 id={titleId}>Talk to a bot</h2>
      <button type="button" className="bot-conversation-close" aria-label="Close bot conversation" onClick={closeConversation}>×</button>
    </header>
    <div className="bot-conversation-options">
      {bots.length > 1 && <label className="bot-conversation-select">
        <span>Bot</span>
        <select value={bot?.id} onChange={event => setSelectedBot(event.target.value)} disabled={micState !== "idle" || pending}>
          {bots.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}
        </select>
      </label>}
      {Recognition && <button type="button" aria-pressed={autoSend} disabled={micState !== "idle"}
        onClick={() => setAutoSend(!autoSend)}>Send voice automatically</button>}
      {canRead && <button type="button" className="bot-conversation-read" aria-pressed={readReplies} onClick={() => {
        if (readReplies) {
          stopPlayback();
          setUnreadReply("");
        }
        setReadReplies(!readReplies);
      }}>Read replies aloud</button>}
      {readReplies && unreadReply && <button type="button" disabled={micState !== "idle"} onClick={() => speakReply(unreadReply)}>Play reply</button>}
    </div>
    <div ref={log} className="bot-conversation-log" role="log" aria-label="Shared bot conversation" tabIndex={0}>
      {entries.length === 0 && <p className="bot-conversation-empty">{bot ? `Ask ${bot.name} about the game.` : "There are no bots at this table."}</p>}
      {entries.map(entry => <article key={entry.requestId} className="bot-conversation-exchange">
        <div className={`bot-conversation-question${entry.playerId === localId ? " is-local" : ""}`}>
          <b>{entry.playerId === localId ? "You" : playerName(entry.playerId, "Player")}</b>
          <p>{entry.question}</p>
        </div>
        <div className="bot-conversation-reply">
          <b>{playerName(entry.botId, "Bot")}</b>
          <p>{entry.reply}</p>
        </div>
      </article>)}
    </div>
    <form className="bot-conversation-form" onSubmit={submit}>
      <label className="bot-conversation-input">
        <span>Your question</span>
        <textarea value={draft} onChange={event => setDraft(event.target.value)} maxLength={BOT_QUESTION_LIMIT} rows={2}
          readOnly={micState !== "idle"} disabled={!canAsk} />
      </label>
      {bot && <p className="bot-conversation-privacy">The room sees your question and the reply. Cloudflare AI processes the question text.</p>}
      <div className="bot-conversation-actions">
        {Recognition && <button type="button" className="bot-conversation-mic" aria-pressed={micState !== "idle"}
          disabled={!canAsk || pending || micState === "stopping"} onClick={toggleMicrophone}>
          {micState === "idle" ? "Start microphone" : "Stop microphone"}
        </button>}
        <button type="submit" className="bot-conversation-send" disabled={!canAsk || pending || micState !== "idle" || !draft.trim()}>Send</button>
      </div>
      <p className="bot-conversation-status" role="status">{status}</p>
      {error && <p className="bot-conversation-error" role="alert">{error}</p>}
    </form>
  </dialog>;
}
