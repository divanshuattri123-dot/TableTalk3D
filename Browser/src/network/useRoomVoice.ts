import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceClientMessage, VoicePeer, VoiceServerMessage, VoiceSignal } from "./protocol";

const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
const JOIN_TIMEOUT_MS = 10_000;
const MAX_PENDING_CANDIDATES = 128;

type VoiceStatus = "off" | "joining" | "joined";
type SendVoice = (message: VoiceClientMessage) => boolean;
type SubscribeVoice = (listener: (message: VoiceServerMessage) => void) => () => void;

interface PeerConnection {
  pc: RTCPeerConnection;
  audio?: HTMLAudioElement;
  audioBlocked: boolean;
  failed: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  queue: Promise<void>;
}

interface VoiceSession {
  self?: string;
  stream?: MediaStream;
  track?: MediaStreamTrack;
  announced: boolean;
  muted: boolean;
  joinTimer?: number;
  peers: Map<string, PeerConnection>;
}

function closePeer(peer: PeerConnection) {
  const { pc, audio } = peer;
  pc.onconnectionstatechange = null;
  pc.oniceconnectionstatechange = null;
  pc.onicecandidate = null;
  pc.ontrack = null;
  pc.close();
  if (audio) {
    audio.pause();
    audio.srcObject = null;
    audio.remove();
  }
}

function microphoneError(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return "Allow microphone access in your browser to join voice chat.";
    }
    if (error.name === "NotFoundError") return "No microphone was found.";
    if (error.name === "NotReadableError") return "Your microphone is unavailable. Check that it is connected and try again.";
  }
  return "Could not start your microphone. Try joining voice chat again.";
}

export function useRoomVoice(connected: boolean, send: SendVoice, subscribe: SubscribeVoice) {
  const current = useRef<VoiceSession | undefined>(undefined);
  const transport = useRef(send);
  const [status, setStatus] = useState<VoiceStatus>("off");
  const [muted, setMutedState] = useState(false);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [track, setTrack] = useState<MediaStreamTrack>();
  const [error, setError] = useState<string>();
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [peerFailed, setPeerFailed] = useState(false);

  useEffect(() => { transport.current = send; }, [send]);

  const dispose = useCallback((notify: boolean) => {
    const session = current.current;
    if (!session) return;
    current.current = undefined;
    window.clearTimeout(session.joinTimer);
    if (session.track) session.track.onended = null;
    session.stream?.getTracks().forEach(mediaTrack => mediaTrack.stop());
    session.peers.forEach(closePeer);
    if (notify && session.announced) transport.current({ type: "voice_leave" });
  }, []);

  const leave = useCallback((message?: string) => {
    dispose(true);
    setStatus("off");
    setTrack(undefined);
    setMutedState(false);
    setPeers([]);
    setAudioBlocked(false);
    setPeerFailed(false);
    setError(message);
  }, [dispose]);

  const updatePeerState = useCallback(() => {
    const activePeers = [...(current.current?.peers.values() ?? [])];
    setAudioBlocked(activePeers.some(peer => peer.audioBlocked));
    setPeerFailed(activePeers.some(peer => peer.failed));
  }, []);

  const playPeer = useCallback((session: VoiceSession, id: string, peer: PeerConnection) => {
    const audio = peer.audio;
    if (!audio) return;
    const setBlocked = (blocked: boolean) => {
      if (current.current !== session || session.peers.get(id) !== peer || peer.audio !== audio) return;
      peer.audioBlocked = blocked;
      updatePeerState();
    };
    void audio.play().then(() => setBlocked(false), (playError: unknown) => {
      if (playError instanceof DOMException && playError.name === "NotAllowedError") setBlocked(true);
    });
  }, [updatePeerState]);

  const enableAudio = useCallback(() => {
    const session = current.current;
    session?.peers.forEach((peer, id) => playPeer(session, id, peer));
  }, [playPeer]);

  useEffect(() => {
    function isActive(session: VoiceSession, id: string, peer: PeerConnection) {
      return current.current === session && session.peers.get(id) === peer;
    }

    function enqueue(session: VoiceSession, id: string, peer: PeerConnection, task: () => Promise<void>) {
      peer.queue = peer.queue.then(async () => {
        if (isActive(session, id, peer)) await task();
      }).catch(() => {
        if (!isActive(session, id, peer)) return;
        peer.failed = true;
        updatePeerState();
      });
    }

    async function sendDescription(session: VoiceSession, id: string, peer: PeerConnection, type: "offer" | "answer") {
      const { pc } = peer;
      const description = type === "offer" ? await pc.createOffer() : await pc.createAnswer();
      if (!isActive(session, id, peer)) return;
      await pc.setLocalDescription(description);
      const sdp = pc.localDescription?.sdp;
      if (sdp && isActive(session, id, peer)) {
        transport.current({ type: "voice_signal", to: id, signal: { description: { type, sdp } } });
      }
    }

    function receiveSignal(session: VoiceSession, id: string, peer: PeerConnection, signal: VoiceSignal) {
      enqueue(session, id, peer, async () => {
        const { pc } = peer;
        if ("candidate" in signal) {
          if (pc.remoteDescription) await pc.addIceCandidate(signal.candidate).catch(() => undefined);
          else if (peer.pendingCandidates.length < MAX_PENDING_CANDIDATES) peer.pendingCandidates.push(signal.candidate);
          return;
        }

        const { description } = signal;
        if (!session.self) return;
        const offerer = session.self < id;
        if (description.type === "offer" ? offerer || pc.signalingState !== "stable"
          : !offerer || pc.signalingState !== "have-local-offer") return;
        await pc.setRemoteDescription(description);
        if (description.type === "offer") await sendDescription(session, id, peer, "answer");
        const candidates = peer.pendingCandidates.splice(0);
        for (const candidate of candidates) {
          if (!isActive(session, id, peer)) return;
          // A stale candidate can fail without preventing the remaining paths from being tested.
          await pc.addIceCandidate(candidate).catch(() => undefined);
        }
      });
    }

    function connectPeer(session: VoiceSession, id: string) {
      if (!session.self || !session.stream || !session.track) return;
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const peer: PeerConnection = { pc, pendingCandidates: [], queue: Promise.resolve(), audioBlocked: false, failed: false };
      session.peers.set(id, peer);
      const refreshConnectionState = () => {
        if (!isActive(session, id, peer)) return;
        if (pc.connectionState === "failed" || pc.iceConnectionState === "failed") peer.failed = true;
        else if (pc.connectionState === "connected" || pc.iceConnectionState === "connected" ||
          pc.iceConnectionState === "completed") peer.failed = false;
        updatePeerState();
      };
      pc.onconnectionstatechange = refreshConnectionState;
      pc.oniceconnectionstatechange = refreshConnectionState;
      pc.onicecandidate = ({ candidate }) => {
        if (candidate?.candidate && isActive(session, id, peer)) {
          const { candidate: value, sdpMid, sdpMLineIndex, usernameFragment } = candidate;
          transport.current({ type: "voice_signal", to: id, signal: {
            candidate: { candidate: value, sdpMid, sdpMLineIndex, usernameFragment }
          } });
        }
      };
      pc.ontrack = event => {
        if (event.track.kind !== "audio" || !isActive(session, id, peer)) return;
        const audio = peer.audio ?? document.createElement("audio");
        if (!peer.audio) {
          audio.autoplay = true;
          audio.setAttribute("playsinline", "");
          audio.hidden = true;
          document.body.append(audio);
          peer.audio = audio;
        }
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        playPeer(session, id, peer);
      };
      pc.addTrack(session.track, session.stream);
      // Both sides see the same connection IDs. Only the one with the smaller ID creates an offer.
      if (session.self < id) enqueue(session, id, peer, () => sendDescription(session, id, peer, "offer"));
    }

    return subscribe(message => {
      const session = current.current;
      if (!session?.announced) return;
      if (message.type === "voice_signal") {
        const peer = session.peers.get(message.from);
        if (peer) receiveSignal(session, message.from, peer, message.signal);
        return;
      }
      if (session.self && session.self !== message.self) {
        leave("The table reconnected. Join voice chat again when you’re ready.");
        return;
      }
      session.self = message.self;
      window.clearTimeout(session.joinTimer);
      setStatus("joined");
      const others = message.peers.filter(peer => peer.id !== message.self);
      setPeers(others);
      const ids = new Set(others.map(peer => peer.id));
      for (const [id, peer] of session.peers) {
        if (ids.has(id)) continue;
        session.peers.delete(id);
        closePeer(peer);
      }
      updatePeerState();
      for (const id of ids) {
        if (session.peers.has(id)) continue;
        try {
          connectPeer(session, id);
        } catch {
          const peer = session.peers.get(id);
          if (peer) {
            session.peers.delete(id);
            closePeer(peer);
          }
          setError("Could not open a voice connection with another player.");
        }
      }
    });
  }, [leave, playPeer, subscribe, updatePeerState]);

  useEffect(() => {
    if (!connected && current.current) leave("The table disconnected. Rejoin voice chat when it reconnects.");
  }, [connected, leave]);

  useEffect(() => {
    function onOffline() {
      if (current.current) leave("The table disconnected. Rejoin voice chat when it reconnects.");
    }
    function onPageHide() {
      if (current.current) leave();
    }
    window.addEventListener("offline", onOffline);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("pagehide", onPageHide);
      dispose(true);
    };
  }, [dispose, leave]);

  const join = useCallback(async (startMuted = false) => {
    if (current.current) return;
    if (!connected) {
      setError("Connect to the table before joining voice chat.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      setError("Voice chat needs a browser with microphone access on a secure connection.");
      return;
    }
    const session: VoiceSession = { peers: new Map(), announced: false, muted: startMuted };
    current.current = session;
    setError(undefined);
    setMutedState(startMuted);
    setStatus("joining");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (current.current !== session) {
        stream.getTracks().forEach(mediaTrack => mediaTrack.stop());
        return;
      }
      session.stream = stream;
      const microphone = stream.getAudioTracks()[0];
      if (!microphone) {
        leave("No microphone was found.");
        return;
      }
      session.track = microphone;
      microphone.enabled = !session.muted;
      microphone.onended = () => {
        if (current.current === session) leave("Your microphone disconnected. Join voice chat again to reconnect it.");
      };
      setTrack(microphone);
      session.announced = true;
      session.joinTimer = window.setTimeout(() => leave("Could not join voice chat. Try again."), JOIN_TIMEOUT_MS);
      if (!transport.current({ type: "voice_join", muted: session.muted })) {
        session.announced = false;
        leave("Connect to the table before joining voice chat.");
      }
    } catch (cause) {
      if (current.current === session) leave(microphoneError(cause));
    }
  }, [connected, leave]);

  const setMuted = useCallback((value: boolean) => {
    const session = current.current;
    if (!session) return;
    session.muted = value;
    if (session.track) session.track.enabled = !value;
    setMutedState(value);
    if (session.announced) transport.current({ type: "voice_mute", muted: value });
  }, []);

  return {
    join, leave, setMuted, status, muted, peers, track, audioBlocked, enableAudio,
    error: error ?? (peerFailed ? "Voice could not connect to one or more players on this network." : undefined)
  };
}
