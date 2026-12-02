import { useCallback, useEffect, useRef, useState } from "react";
import PartySocket from "partysocket";
import type { GameAction, GameState, PlayerInput } from "../engine/types";
import { BOT_CHAT_CONTEXT_TURNS, BOT_QUESTION_LIMIT } from "./protocol";
import type { BotChatEntry, BotChatLanguage, ConnectionState, VoiceClientMessage, VoiceServerMessage } from "./protocol";
import { RoomConnection } from "./roomConnection";
import { roomAddress } from "./address";

export interface Session { roomCode: string; player: PlayerInput }

export function useGameRoom(session: Session | undefined, previewRoomCode = "") {
  const roomCode = session?.roomCode ?? previewRoomCode;
  const linkRef = useRef<RoomConnection | null>(null);
  const [game, setGame] = useState<GameState>();
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [error, setError] = useState<string>();
  const [botChatAvailable, setBotChatAvailable] = useState(false);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const voiceListeners = useRef(new Set<(message: VoiceServerMessage) => void>());
  const [botChatEntries, setBotChatEntries] = useState<BotChatEntry[]>([]);
  const [botChatPending, setBotChatPending] = useState(false);
  const [botChatError, setBotChatError] = useState<string>();
  const entriesRef = useRef<BotChatEntry[]>([]);
  const gameRef = useRef<GameState | undefined>(undefined);
  gameRef.current = game;
  const requestRef = useRef<{ id: string; timer: number } | undefined>(undefined);
  const transcribeWaiters = useRef(new Map<string, { resolve: (value: { text: string; language?: BotChatLanguage } | undefined) => void; timer: number }>());
  const chatSequence = useRef(0);

  const finishBotChat = useCallback((id: string, message?: string) => {
    if (requestRef.current?.id !== id) return;
    window.clearTimeout(requestRef.current.timer);
    requestRef.current = undefined;
    setBotChatPending(false);
    setBotChatError(message);
  }, []);

  useEffect(() => {
    if (!roomCode) return;
    setGame(undefined); setError(undefined); setConnection("connecting");
    setVoiceAvailable(false); setBotChatAvailable(false); setBotChatEntries([]); setBotChatPending(false); setBotChatError(undefined);
    entriesRef.current = [];
    const socket = new PartySocket({ ...roomAddress(import.meta.env.VITE_PARTYKIT_HOST, window.location, import.meta.env.DEV), room: roomCode, party: "main",
      maxRetries: Infinity, minReconnectionDelay: 750, maxReconnectionDelay: 8_000,
      connectionTimeout: 10_000, maxEnqueuedMessages: 0,
      query: session ? { seat: session.player.id } : {} });
    const clientId = globalThis.crypto?.randomUUID?.() ?? `seat-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const link = new RoomConnection(socket, {
      state: setGame,
      status: (status) => {
        setConnection(status);
        if (status === "offline" || status === "reconnecting") {
          const pending = requestRef.current;
          if (pending) finishBotChat(pending.id, "The connection dropped. Ask again when the table reconnects.");
        }
      },
      error: setError,
      botChatAvailable: setBotChatAvailable,
      voiceAvailable: setVoiceAvailable,
      voiceMessage: message => voiceListeners.current.forEach(listener => listener(message)),
      botChatReply: entry => {
        if (!entriesRef.current.some(previous => previous.requestId === entry.requestId)) {
          entriesRef.current = [...entriesRef.current.slice(-19), entry];
          setBotChatEntries(entriesRef.current);
        }
        finishBotChat(entry.requestId);
      },
      botChatError: finishBotChat,
      voiceTranscript: (requestId, text, language) => {
        const waiter = transcribeWaiters.current.get(requestId);
        if (!waiter) return;
        window.clearTimeout(waiter.timer);
        transcribeWaiters.current.delete(requestId);
        waiter.resolve(text ? { text, language } : undefined);
      },
    }, session?.player, clientId);
    linkRef.current = link;
    const open = () => link.open(), close = () => link.disconnected(!navigator.onLine);
    const message = (event: MessageEvent) => link.receive(String(event.data));
    const resume = () => { if (document.visibilityState === "visible" && navigator.onLine) link.resume(); };
    const offline = () => link.disconnected(true);
    socket.addEventListener("open", open); socket.addEventListener("close", close);
    socket.addEventListener("message", message); socket.addEventListener("error", close);
    window.addEventListener("online", resume); window.addEventListener("offline", offline);
    window.addEventListener("pageshow", resume); document.addEventListener("visibilitychange", resume);
    const heartbeat = window.setInterval(() => { if (document.visibilityState === "visible") link.tick(); }, 5_000);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener("online", resume); window.removeEventListener("offline", offline);
      window.removeEventListener("pageshow", resume); document.removeEventListener("visibilitychange", resume);
      socket.removeEventListener("open", open); socket.removeEventListener("close", close);
      socket.removeEventListener("message", message); socket.removeEventListener("error", close);
      socket.close(1000, "Leaving game"); linkRef.current = null;
      if (requestRef.current) window.clearTimeout(requestRef.current.timer);
      requestRef.current = undefined;
      for (const waiter of transcribeWaiters.current.values()) {
        window.clearTimeout(waiter.timer);
        waiter.resolve(undefined);
      }
      transcribeWaiters.current.clear();
    };
  }, [session?.player.color, session?.player.id, session?.player.name, roomCode, finishBotChat]);
  const sendAction = useCallback((action: GameAction) => linkRef.current?.sendAction(action) ?? false, []);
  const reconnect = useCallback(() => linkRef.current?.retry(), []);
  const sendVoice = useCallback((message: VoiceClientMessage) => linkRef.current?.sendVoice(message) ?? false, []);
  const subscribeVoice = useCallback((listener: (message: VoiceServerMessage) => void) => {
    const listeners = voiceListeners.current;
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
  const localPlayerId = session?.player.id;
  const sendBotChat = useCallback((botId: string, question: string, language?: BotChatLanguage) => {
    const text = [...question.trim()].slice(0, BOT_QUESTION_LIMIT).join("");
    if (!text || requestRef.current) return false;
    const requestId = globalThis.crypto?.randomUUID?.() ?? `chat-${Date.now()}-${++chatSequence.current}`;
    const players = gameRef.current?.players ?? [];
    const seatLabelFor = (playerId: string) => {
      const idx = players.findIndex(player => player.id === playerId && !player.bot);
      return idx >= 0 ? `Player ${idx + 1}` : undefined;
    };
    const history = entriesRef.current
      .filter(entry => entry.botId === botId && (entry.question || entry.eventKind === "trade" || entry.eventKind === "auction"))
      .slice(-BOT_CHAT_CONTEXT_TURNS)
      .map(({ question: q, reply, playerId }) => {
        if (!q) return { question: "", reply, speaker: "you" as const };
        const isSelf = playerId === localPlayerId;
        const speakerLabel = isSelf ? undefined : seatLabelFor(playerId);
        return {
          question: q,
          reply,
          speaker: isSelf ? "you" as const : "another" as const,
          ...(speakerLabel ? { speakerLabel } : {}),
        };
      });
    if (!linkRef.current?.sendBotChat({ type: "bot_chat", requestId, botId, text, history, language })) {
      setBotChatError("The AI conversation will be available when the table reconnects.");
      return false;
    }
    requestRef.current = { id: requestId, timer: window.setTimeout(() =>
      finishBotChat(requestId, "The AI player took too long to answer. Try again."), 25_000) };
    setBotChatPending(true);
    setBotChatError(undefined);
    return true;
  }, [finishBotChat, localPlayerId]);
  const transcribeAudio = useCallback((audio: string, language?: BotChatLanguage) => {
    return new Promise<{ text: string; language?: BotChatLanguage } | undefined>(resolve => {
      const requestId = globalThis.crypto?.randomUUID?.() ?? `stt-${Date.now()}-${++chatSequence.current}`;
      if (!linkRef.current?.sendVoiceTranscribe({ type: "voice_transcribe", requestId, audio, language })) {
        resolve(undefined);
        return;
      }
      const timer = window.setTimeout(() => {
        transcribeWaiters.current.delete(requestId);
        resolve(undefined);
      }, 15_000);
      transcribeWaiters.current.set(requestId, { resolve, timer });
    });
  }, []);
  return { game: game?.roomCode === roomCode ? game : undefined, connection, error, sendAction, reconnect,
    botChatAvailable, botChatEntries, botChatError, botChatPending, sendBotChat, transcribeAudio, voiceAvailable, sendVoice, subscribeVoice };
}
