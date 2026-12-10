import { useEffect, useRef, useState } from "react";
import type { PlayerCommand, PresidentSnapshot } from "./engine";

export interface Seat {
  name: string;
  token: string;
}

export interface Session extends Seat {
  room: string;
  create?: boolean;
}

type RoomMessage =
  | { type: "state"; state: PresidentSnapshot; you: string; now: number }
  | { type: "error"; message: string; fatal?: boolean };

type Connection = "connecting" | "connected" | "retrying" | "closed";

const roomAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const seatKey = (room: string) => `president-simulator:seat:${room}`;
export const normalizeRoom = (value: string) => value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6);

export function createRoomCode() {
  return Array.from(crypto.getRandomValues(new Uint32Array(6)), value => roomAlphabet[value % roomAlphabet.length]).join("");
}

export function createSeatToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  // A random seat on local HTTP needs the same UUID format as rooms opened over HTTPS.
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export function savedSeat(room: string): Seat | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(seatKey(room)) ?? "null") as Partial<Seat> | null;
    if (typeof value?.name === "string" && typeof value.token === "string")
      return { name: value.name, token: value.token };
  } catch { /* Room links still work when browser storage is unavailable. */ }
}

function roomServerUrl(room: string) {
  const host = import.meta.env.VITE_PRESIDENT_HOST ||
    (import.meta.env.DEV ? `${location.hostname}:8792` : "");
  if (!host) return undefined;
  const url = new URL(host.includes("://") ? host : `${location.protocol === "https:" ? "wss" : "ws"}://${host}`);
  url.protocol = url.protocol === "https:" || url.protocol === "wss:" ? "wss:" : "ws:";
  url.pathname = `/parties/president/${room}`;
  return url.href;
}

export function usePresidentRoom(session: Session) {
  const [connection, setConnection] = useState<Connection>("connecting");
  const [snapshot, setSnapshot] = useState<PresidentSnapshot>();
  const [you, setYou] = useState<string>();
  const [message, setMessage] = useState("");
  const [clockOffset, setClockOffset] = useState(0);
  const socket = useRef<WebSocket>(null);
  const ready = useRef(false);

  useEffect(() => {
    const { room, create, token, name } = session;
    const target = roomServerUrl(room);
    if (!target) {
      setConnection("closed");
      setMessage("The multiplayer server is unavailable for this build.");
      return;
    }

    let stopped = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let welcomeTimer: ReturnType<typeof setTimeout> | undefined;
    let failedAttempts = 0;
    let hasSeat = false;

    const connect = () => {
      ready.current = false;
      const ws = new WebSocket(target);
      socket.current = ws;
      ws.onopen = () => ws.send(JSON.stringify({ type: "hello", token, name, create: !hasSeat && create }));
      welcomeTimer = setTimeout(() => ws.close(), 10_000);
      ws.onmessage = event => {
        const packet = JSON.parse(event.data) as RoomMessage;
        if (packet.type === "error") {
          setMessage(packet.message);
          if (packet.fatal) {
            stopped = true;
            setConnection("closed");
            ws.close();
          }
          return;
        }
        if (packet.type !== "state") return;
        clearTimeout(welcomeTimer);
        if (!hasSeat) {
          const url = new URL(location.href);
          url.searchParams.set("room", room);
          history.replaceState({}, "", url);
          try { localStorage.setItem(seatKey(room), JSON.stringify({ name, token })); }
          catch { /* A live seat can still play without saving in this browser. */ }
        }
        hasSeat = true;
        if (!ready.current) setMessage("");
        ready.current = true;
        failedAttempts = 0;
        setConnection("connected");
        setClockOffset(packet.now - Date.now());
        setYou(packet.you);
        setSnapshot(packet.state);
      };
      ws.onclose = () => {
        clearTimeout(welcomeTimer);
        ready.current = false;
        if (stopped) return;
        if (!hasSeat && failedAttempts >= 3) {
          setConnection("closed");
          setMessage("Couldn’t reach the multiplayer server. Check your connection and try again.");
          return;
        }
        setConnection("retrying");
        retryTimer = setTimeout(connect, Math.min(5000, 750 * 2 ** failedAttempts++));
      };
    };
    connect();
    return () => {
      stopped = true;
      ready.current = false;
      clearTimeout(retryTimer);
      clearTimeout(welcomeTimer);
      socket.current?.close();
      socket.current = null;
    };
  }, [session]);

  function send(command: PlayerCommand) {
    if (!ready.current || !snapshot || socket.current?.readyState !== WebSocket.OPEN) return;
    setMessage("");
    socket.current.send(JSON.stringify({ type: "command", round: snapshot.round, command }));
  }

  return { connection, snapshot, you, clockOffset, message, send };
}
