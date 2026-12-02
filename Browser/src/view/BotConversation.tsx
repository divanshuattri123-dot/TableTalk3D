import { useEffect, useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Player } from "../engine/types";
import type { useRoomVoice } from "../network/useRoomVoice";
import { BOT_QUESTION_LIMIT, botChatLanguage, hindiText } from "../network/protocol";
import type { BotChatEntry, BotChatLanguage } from "../network/protocol";
import { createBotUtterance } from "./botVoice";
import { addressedBot } from "./voiceAddress";
import { useBotCalls } from "./useBotCalls";
import "./botConversation.css";

interface BotConversationProps {
  open: boolean;
  players: Player[];
  localId: string;
  connected: boolean;
  botsAvailable: boolean;
  voice: ReturnType<typeof useRoomVoice>;
  entries: BotChatEntry[];
  error?: string;
  pending: boolean;
  onClose: () => void;
  onSend: (botId: string, text: string, language?: BotChatLanguage) => boolean;
}

export function BotConversation({ open, players, localId, connected, botsAvailable, voice, entries, error, pending, onClose, onSend }: BotConversationProps) {
  const [selectedBot, setSelectedBot] = useState("");
  const [draft, setDraft] = useState("");
  const [language, setLanguage] = useState<BotChatLanguage>();
  const [callBots, setCallBots] = useState(false);
  const [readReplies, setReadReplies] = useState(true);
  const [unreadReply, setUnreadReply] = useState<BotChatEntry>();
  const [audioError, setAudioError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set(entries.map(entry => entry.requestId)));
  const lastQuestion = useRef("");
  const speaking = useRef<SpeechSynthesisUtterance | undefined>(undefined);
  const quietUntil = useRef(0);
  const titleId = useId();
  const bots = botsAvailable ? players.filter(player => player.bot && !player.bankrupt) : [];
  const bot = bots.find(player => player.id === selectedBot) ?? bots[0];
  const canRead = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  const inVoice = voice.status === "joined";
  const locale = language ?? navigator.language ?? "en-IN";
  const hindi = locale.toLowerCase().startsWith("hi");
  const { canRecognize, voiceError } = useBotCalls(voice.track, inVoice && !voice.muted && callBots && !!bot, locale, words => {
    if (pending || speaking.current || performance.now() < quietUntil.current) return;
    const target = addressedBot(words, bots);
    if (target) onSend(target, words, language);
  });

  useEffect(() => {
    const node = dialog.current;
    if (open && !node?.open) node?.showModal();
    if (!open && node?.open) node.close();
  }, [open]);

  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries, open]);

  useEffect(() => {
    if (open && canRead) window.speechSynthesis.getVoices();
  }, [open, canRead]);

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
      if (canRead && readReplies && inVoice) speakReply(entry);
    }
  }, [canRead, entries, inVoice, readReplies]);

  useEffect(() => {
    if (!inVoice) stopPlayback();
    return stopPlayback;
  }, [inVoice]);

  function stopPlayback() {
    if (speaking.current) {
      speaking.current = undefined;
      window.speechSynthesis.cancel();
      quietUntil.current = performance.now() + 400;
    }
  }

  function speakReply(entry: BotChatEntry) {
    const replyLang = entry.commentHi && hindi ? "hi-IN" : entry.language;
    const reply = replyLang === "hi-IN" && entry.commentHi ? entry.commentHi : entry.reply;
    const utterance = createBotUtterance(reply, entry.botId, replyLang, entry.tone);
    if (utterance.lang.toLowerCase().startsWith("hi") && !utterance.voice && window.speechSynthesis.getVoices().length) {
      setAudioError("This device has no Hindi speech voice. The Hindi reply is in the chat.");
      return;
    }
    setAudioError("");
    const finish = () => {
      if (speaking.current !== utterance) return;
      speaking.current = undefined;
      quietUntil.current = performance.now() + 500;
    };
    utterance.onstart = () => setUnreadReply(undefined);
    utterance.onend = finish;
    utterance.onerror = event => {
      finish();
      if (event.error === "language-unavailable" || event.error === "voice-unavailable") {
        setAudioError("This device has no speech voice for this reply. You can read it in the chat.");
      } else if (event.error !== "interrupted" && event.error !== "canceled") {
        setUnreadReply(entry);
      }
    };
    speaking.current = utterance;
    window.speechSynthesis.speak(utterance);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = draft.trim();
    const target = addressedBot(question, bots) ?? bot?.id;
    if (!connected || !target || pending || !question) return;
    if (onSend(target, question, language)) {
      lastQuestion.current = question;
      setDraft("");
    }
  }

  const playerName = (id: string, fallback: string) => players.find(player => player.id === id)?.name ?? fallback;
  const status = voice.status === "joining" ? "Connecting your microphone…" :
    !connected ? "Reconnecting to the room…" : voice.error ?? voiceError ?? audioError;
  const latest = entries.at(-1);

  return <dialog ref={dialog} className="bot-conversation" aria-labelledby={titleId} onCancel={event => {
    event.preventDefault();
    onClose();
  }}>
    <header className="bot-conversation-header">
      <h2 id={titleId}>Voice Chat</h2>
      <button type="button" className="bot-conversation-close" aria-label="Close voice chat panel" onClick={onClose}>×</button>
    </header>
    <div className="voice-chat-controls">
      {inVoice ? <>
        <button type="button" aria-pressed={voice.muted} onClick={() => voice.setMuted(!voice.muted)}>{voice.muted ? "Unmute microphone" : "Mute microphone"}</button>
        <button type="button" onClick={() => voice.leave()}>Leave voice</button>
      </> : <button type="button" className="bot-conversation-send" disabled={!connected || voice.status === "joining"} onClick={() => void voice.join()}>
        Join voice chat
      </button>}
      {voice.audioBlocked && <button type="button" onClick={() => voice.enableAudio()}>Enable room audio</button>}
      {inVoice && <span className="voice-chat-roster" aria-label="People in voice chat">
        {voice.peers.length ? voice.peers.map(peer => playerName(peer.playerId, "Player") + (peer.muted ? " (muted)" : "")).join(", ") : "Waiting for friends to join voice"}
      </span>}
    </div>
    {bot && <div className="bot-conversation-options">
      <label className="bot-conversation-select">
        <span>Language</span>
        <select value={language ?? ""} onChange={event => { setLanguage(botChatLanguage(event.target.value)); setAudioError(""); }}>
          <option value="">Automatic</option>
          <option value="hi-IN" lang="hi">हिन्दी (Hindi)</option>
          <option value="en-IN">English</option>
        </select>
      </label>
      {canRecognize && <button type="button" aria-pressed={callBots} onClick={() => setCallBots(!callBots)}>Call bots by name</button>}
      {canRead && <button type="button" className="bot-conversation-read" aria-pressed={readReplies} onClick={() => {
        if (readReplies) stopPlayback();
        setReadReplies(!readReplies);
      }}>Read bot replies aloud</button>}
      {canRead && (unreadReply || latest) && <button type="button" onClick={() => { stopPlayback(); speakReply((unreadReply ?? latest)!); }}>Play latest reply</button>}
    </div>}
    {status && <p className="bot-conversation-status" role="status">{status}</p>}
    {!inVoice && <p className="bot-conversation-privacy">Join to speak live with friends. Closing this panel keeps voice connected.</p>}
    {bot && <>
      <div ref={log} className="bot-conversation-log" role="log" aria-label="Bot conversation" tabIndex={0}>
        {entries.length === 0 && <p className="bot-conversation-empty">{inVoice && callBots ?
          `Try “${bot.name.replace(/^AI /, "")}, wanna make a trade?”` : "Turn on Call bots by name to bring an AI player into the conversation, or type a question."}</p>}
        {entries.map(entry => <article key={entry.requestId} className="bot-conversation-exchange">
          {entry.question && <div className={`bot-conversation-question${entry.playerId === localId ? " is-local" : ""}`}>
            <b>{entry.playerId === localId ? "You" : playerName(entry.playerId, "Player")}</b>
            <p lang={hindiText(entry.question) ? "hi-IN" : undefined}>{entry.question}</p>
          </div>}
          <div className="bot-conversation-reply">
            <b>{playerName(entry.botId, "Bot")}</b>
            <p lang={entry.commentHi && hindi ? "hi-IN" : entry.language}>{entry.commentHi && hindi ? entry.commentHi : entry.reply}</p>
          </div>
        </article>)}
      </div>
      <form className="bot-conversation-form" onSubmit={submit}>
        <div className="voice-chat-compose">
          {bots.length > 1 && <label className="bot-conversation-select">
            <span>Message</span>
            <select value={bot.id} onChange={event => setSelectedBot(event.target.value)} disabled={pending}>
              {bots.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}
            </select>
          </label>}
          <label className="bot-conversation-input">
            <span>Your question</span>
            <input value={draft} onChange={event => setDraft(event.target.value)} maxLength={BOT_QUESTION_LIMIT} disabled={!connected} />
          </label>
          <button type="submit" className="bot-conversation-send" disabled={!connected || pending || !draft.trim()}>{pending ? "Waiting…" : "Send"}</button>
        </div>
        {callBots && <p className="bot-conversation-privacy">Your browser’s speech service listens for AI names. Questions sent to a bot are shared with the table and processed by Cloudflare AI.</p>}
        {error && <p className="bot-conversation-error" role="alert">{error}</p>}
      </form>
    </>}
  </dialog>;
}
