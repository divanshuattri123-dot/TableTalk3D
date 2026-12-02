import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceClientMessage, VoicePeer, VoiceServerMessage, VoiceSignal } from "./protocol";

const ICE_SERVERS: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];
const JOIN_TIMEOUT_MS = 10_000;
const MAX_PENDING_CANDIDATES = 128;
const VAD_POLL_MS = 160;
const VAD_THRESHOLD = 0.022;
const VAD_HOLD_MS = 900;

export type VoiceStatus = "off" | "joining" | "joined";
export type SendVoice = (message: VoiceClientMessage) => boolean;
export type SubscribeVoice = (listener: (message: VoiceServerMessage) => void) => () => void;

interface AudioMeter {
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  samples: Float32Array<ArrayBuffer>;
}

interface PeerConnection {
  pc: RTCPeerConnection;
  transceiver?: RTCRtpTransceiver;
  audio?: HTMLAudioElement;
  remoteStream?: MediaStream;
  meter?: AudioMeter;
  audioBlocked: boolean;
  failed: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  queue: Promise<void>;
}

interface VoiceSession {
  self?: string;
  stream?: MediaStream;
  track?: MediaStreamTrack;
  localMeter?: AudioMeter;
  announced: boolean;
  speakerOn: boolean;
  micOn: boolean;
  requestingMic: boolean;
  joinTimer?: number;
  peers: Map<string, PeerConnection>;
}

function disposeMeter(meter?: AudioMeter) {
  if (!meter) return;
  try { meter.source.disconnect(); } catch { /* Already disconnected. */ }
  try { meter.analyser.disconnect(); } catch { /* Already disconnected. */ }
}

function closePeer(peer: PeerConnection) {
  const { pc, audio } = peer;
  disposeMeter(peer.meter);
  peer.meter = undefined;
  pc.onconnectionstatechange = null;
  pc.oniceconnectionstatechange = null;
  pc.onicecandidate = null;
  pc.ontrack = null;
  pc.onnegotiationneeded = null;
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
      return "Microphone blocked. Allow microphone access in your browser to talk.";
    }
    if (error.name === "NotFoundError") return "No microphone was found on this device.";
    if (error.name === "NotReadableError") return "Your microphone is busy or unavailable. Try again.";
  }
  return "Could not turn on your microphone. Try tapping it again.";
}

function measureRms(meter?: AudioMeter) {
  if (!meter) return 0;
  meter.analyser.getFloatTimeDomainData(meter.samples);
  let sum = 0;
  for (let i = 0; i < meter.samples.length; i += 1) {
    const sample = meter.samples[i] ?? 0;
    sum += sample * sample;
  }
  return Math.sqrt(sum / meter.samples.length);
}

export function useRoomVoice(connected: boolean, send: SendVoice, subscribe: SubscribeVoice) {
  const current = useRef<VoiceSession | undefined>(undefined);
  const audioCtxRef = useRef<AudioContext | undefined>(undefined);
  const transport = useRef(send);
  const connectedRef = useRef(connected);
  const desiredSpeakerRef = useRef(true);
  const desiredMicRef = useRef(false);
  const lastRemoteVoiceAt = useRef(0);
  const lastLocalVoiceAt = useRef(0);

  const [status, setStatus] = useState<VoiceStatus>("off");
  const [speakerOn, setSpeakerOnState] = useState(true);
  const [micOn, setMicOnState] = useState(false);
  const [micBusy, setMicBusy] = useState(false);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [track, setTrack] = useState<MediaStreamTrack>();
  const [error, setError] = useState<string>();
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [peerFailed, setPeerFailed] = useState(false);
  const [localSpeaking, setLocalSpeaking] = useState(false);
  const [remoteSpeaking, setRemoteSpeaking] = useState(false);

  useEffect(() => { transport.current = send; }, [send]);
  useEffect(() => { connectedRef.current = connected; }, [connected]);

  const ensureAudioContext = useCallback(() => {
    const Ctor = (globalThis as typeof globalThis & { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return undefined;
    try {
      let ctx = audioCtxRef.current;
      if (!ctx || ctx.state === "closed") {
        ctx = new Ctor();
        audioCtxRef.current = ctx;
      }
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
      return ctx;
    } catch {
      return undefined;
    }
  }, []);

  const createMeter = useCallback((stream: MediaStream): AudioMeter | undefined => {
    const ctx = ensureAudioContext();
    if (!ctx) return undefined;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.45;
      source.connect(analyser);
      return { source, analyser, samples: new Float32Array(new ArrayBuffer(analyser.fftSize * 4)) };
    } catch {
      return undefined;
    }
  }, [ensureAudioContext]);

  const updatePeerState = useCallback(() => {
    const activePeers = [...(current.current?.peers.values() ?? [])];
    setAudioBlocked(activePeers.some(peer => peer.audioBlocked));
    setPeerFailed(activePeers.some(peer => peer.failed));
  }, []);

  const releaseMic = useCallback((session: VoiceSession) => {
    disposeMeter(session.localMeter);
    session.localMeter = undefined;
    if (session.track) session.track.onended = null;
    session.stream?.getTracks().forEach(mediaTrack => mediaTrack.stop());
    session.stream = undefined;
    session.track = undefined;
    setTrack(undefined);
  }, []);

  const disposeSession = useCallback((notify: boolean, keepMicTrack = false) => {
    const session = current.current;
    if (!session) return;
    window.clearTimeout(session.joinTimer);
    session.joinTimer = undefined;
    session.peers.forEach(closePeer);
    session.peers.clear();
    if (notify && session.announced) transport.current({ type: "voice_leave" });
    session.announced = false;
    session.self = undefined;
    if (!keepMicTrack) {
      current.current = undefined;
      releaseMic(session);
      const ctx = audioCtxRef.current;
      audioCtxRef.current = undefined;
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
    }
    setPeers([]);
    setAudioBlocked(false);
    setPeerFailed(false);
    setLocalSpeaking(false);
    setRemoteSpeaking(false);
  }, [releaseMic]);

  const leave = useCallback((message?: string) => {
    desiredMicRef.current = false;
    desiredSpeakerRef.current = false;
    disposeSession(true, false);
    setStatus("off");
    setMicOnState(false);
    setMicBusy(false);
    setSpeakerOnState(false);
    setError(message);
  }, [disposeSession]);

  const playPeer = useCallback((session: VoiceSession, id: string, peer: PeerConnection) => {
    const audio = peer.audio;
    if (!audio) return;
    audio.muted = !session.speakerOn;
    if (!session.speakerOn) {
      if (peer.audioBlocked) {
        peer.audioBlocked = false;
        updatePeerState();
      }
      return;
    }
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
    ensureAudioContext();
    const session = current.current;
    session?.peers.forEach((peer, id) => playPeer(session, id, peer));
  }, [ensureAudioContext, playPeer]);

  const announceSession = useCallback((session: VoiceSession) => {
    if (!connectedRef.current) return false;
    session.announced = true;
    setStatus("joining");
    window.clearTimeout(session.joinTimer);
    session.joinTimer = window.setTimeout(() => {
      if (current.current !== session || session.self) return;
      session.announced = false;
      setStatus("off");
    }, JOIN_TIMEOUT_MS);
    const sent = transport.current({ type: "voice_join", muted: !session.micOn });
    if (!sent) {
      window.clearTimeout(session.joinTimer);
      session.announced = false;
      setStatus("off");
    }
    return sent;
  }, []);

  const ensureSession = useCallback(() => {
    if (current.current) return current.current;
    const session: VoiceSession = {
      peers: new Map(),
      announced: false,
      speakerOn: desiredSpeakerRef.current,
      micOn: desiredMicRef.current,
      requestingMic: false,
    };
    current.current = session;
    return session;
  }, []);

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

    async function sendOffer(session: VoiceSession, id: string, peer: PeerConnection) {
      const { pc } = peer;
      peer.makingOffer = true;
      try {
        const offer = await pc.createOffer();
        if (!isActive(session, id, peer)) return;
        await pc.setLocalDescription(offer);
        const sdp = pc.localDescription?.sdp;
        if (sdp && isActive(session, id, peer)) {
          transport.current({ type: "voice_signal", to: id, signal: { description: { type: "offer", sdp } } });
        }
      } finally {
        peer.makingOffer = false;
      }
    }

    function receiveSignal(session: VoiceSession, id: string, peer: PeerConnection, signal: VoiceSignal) {
      enqueue(session, id, peer, async () => {
        const { pc } = peer;
        if ("candidate" in signal) {
          if (peer.ignoreOffer) return;
          if (pc.remoteDescription) await pc.addIceCandidate(signal.candidate).catch(() => undefined);
          else if (peer.pendingCandidates.length < MAX_PENDING_CANDIDATES) peer.pendingCandidates.push(signal.candidate);
          return;
        }

        const { description } = signal;
        if (!session.self) return;
        const polite = session.self > id;
        const offerCollision = description.type === "offer" && (peer.makingOffer || pc.signalingState !== "stable");
        peer.ignoreOffer = !polite && offerCollision;
        if (peer.ignoreOffer) return;

        if (offerCollision && polite) {
          await pc.setLocalDescription({ type: "rollback" }).catch(() => undefined);
        }
        await pc.setRemoteDescription(description);
        if (!peer.transceiver && typeof pc.getTransceivers === "function") {
          peer.transceiver = pc.getTransceivers().find(t => t.receiver.track?.kind === "audio" || t.sender.track?.kind === "audio");
        }
        if (description.type === "offer") {
          const answer = await pc.createAnswer();
          if (!isActive(session, id, peer)) return;
          await pc.setLocalDescription(answer);
          const sdp = pc.localDescription?.sdp;
          if (sdp && isActive(session, id, peer)) {
            transport.current({ type: "voice_signal", to: id, signal: { description: { type: "answer", sdp } } });
          }
        }
        const candidates = peer.pendingCandidates.splice(0);
        for (const candidate of candidates) {
          if (!isActive(session, id, peer)) return;
          await pc.addIceCandidate(candidate).catch(() => undefined);
        }
      });
    }

    function connectPeer(session: VoiceSession, id: string) {
      if (!session.self || typeof RTCPeerConnection === "undefined") return;
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const peer: PeerConnection = {
        pc,
        pendingCandidates: [],
        queue: Promise.resolve(),
        audioBlocked: false,
        failed: false,
        makingOffer: false,
        ignoreOffer: false,
      };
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
          transport.current({
            type: "voice_signal",
            to: id,
            signal: { candidate: { candidate: value, sdpMid, sdpMLineIndex, usernameFragment } }
          });
        }
      };
      pc.ontrack = event => {
        if (event.track.kind !== "audio" || !isActive(session, id, peer)) return;
        const remoteStream = event.streams[0] ?? new MediaStream([event.track]);
        peer.remoteStream = remoteStream;
        disposeMeter(peer.meter);
        peer.meter = createMeter(remoteStream);
        const audio = peer.audio ?? document.createElement("audio");
        if (!peer.audio) {
          audio.autoplay = true;
          audio.setAttribute("playsinline", "");
          audio.hidden = true;
          document.body.append(audio);
          peer.audio = audio;
        }
        audio.muted = !session.speakerOn;
        audio.srcObject = remoteStream;
        playPeer(session, id, peer);
      };

      const isOfferer = session.self < id;
      if (isOfferer) {
        // Offerer allocates the single audio transceiver up front (recvonly in listen-only mode, sendrecv if mic is live).
        if (typeof pc.addTransceiver === "function") {
          peer.transceiver = session.track && session.stream
            ? pc.addTransceiver(session.track, { direction: "sendrecv", streams: [session.stream] })
            : pc.addTransceiver("audio", { direction: "recvonly" });
        } else if (session.track && session.stream) {
          pc.addTrack(session.track, session.stream);
        }
        enqueue(session, id, peer, () => sendOffer(session, id, peer));
      } else if (session.track && session.stream) {
        // Answerer attaches its mic track if live; Unified Plan binds it cleanly to the incoming offer's audio transceiver.
        pc.addTrack(session.track, session.stream);
      }
    }

    return subscribe(message => {
      const session = current.current;
      if (!session?.announced) return;
      if (message.type === "voice_signal") {
        const peer = session.peers.get(message.from);
        if (peer) receiveSignal(session, message.from, peer, message.signal);
        return;
      }

      // If the room connection re-established with a new connection ID, reset peer handles cleanly
      // while preserving the user's mic/speaker states instead of kicking them out of voice.
      if (session.self && session.self !== message.self) {
        session.peers.forEach(closePeer);
        session.peers.clear();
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
          setError("Could not open audio with another player on this network.");
        }
      }
    });
  }, [createMeter, playPeer, subscribe, updatePeerState]);

  // Auto-join listen-only when speaker or mic is desired and room is connected,
  // and cleanly pause peers while reconnecting so voice resumes automatically after reconnect.
  useEffect(() => {
    if (!connected) {
      if (current.current) {
        disposeSession(false, true);
        setStatus("off");
      }
      return;
    }
    if (!desiredSpeakerRef.current && !desiredMicRef.current) return;
    if (typeof RTCPeerConnection === "undefined") return;
    const session = ensureSession();
    session.speakerOn = desiredSpeakerRef.current;
    session.micOn = desiredMicRef.current && Boolean(session.track && session.track.readyState === "live");
    if (session.track) session.track.enabled = session.micOn;
    if (!session.announced) announceSession(session);
  }, [announceSession, connected, disposeSession, ensureSession]);

  // Lightweight VAD poll for live speaking indicators & remote-speaker deference.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const session = current.current;
      if (!session) return;
      const now = Date.now();
      if (session.micOn && session.track?.readyState === "live") {
        if (measureRms(session.localMeter) > VAD_THRESHOLD) lastLocalVoiceAt.current = now;
      }
      const nextLocal = session.micOn && now - lastLocalVoiceAt.current < VAD_HOLD_MS;
      setLocalSpeaking(prev => (prev === nextLocal ? prev : nextLocal));

      let remoteActive = false;
      if (session.speakerOn) {
        for (const peer of session.peers.values()) {
          if (measureRms(peer.meter) > VAD_THRESHOLD) {
            lastRemoteVoiceAt.current = now;
            remoteActive = true;
            break;
          }
        }
      }
      const nextRemote = session.speakerOn && (remoteActive || now - lastRemoteVoiceAt.current < VAD_HOLD_MS);
      setRemoteSpeaking(prev => (prev === nextRemote ? prev : nextRemote));
    }, VAD_POLL_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    function onPageHide() {
      disposeSession(true, false);
    }
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      disposeSession(true, false);
    };
  }, [disposeSession]);

  const upgradePeersWithMic = useCallback((session: VoiceSession, microphone: MediaStreamTrack) => {
    for (const [id, peer] of session.peers) {
      peer.queue = peer.queue.then(async () => {
        if (current.current !== session || session.peers.get(id) !== peer) return;
        const { pc } = peer;
        const existingTx = peer.transceiver
          ?? (typeof pc.getTransceivers === "function"
            ? pc.getTransceivers().find(t => t.receiver.track?.kind === "audio" || t.sender.track?.kind === "audio")
            : undefined);
        if (existingTx) {
          peer.transceiver = existingTx;
          await existingTx.sender.replaceTrack(microphone);
          if (session.stream && typeof existingTx.sender.setStreams === "function") {
            existingTx.sender.setStreams(session.stream);
          }
          existingTx.direction = "sendrecv";
        } else if (typeof pc.addTransceiver === "function" && session.stream) {
          peer.transceiver = pc.addTransceiver(microphone, { direction: "sendrecv", streams: [session.stream] });
        } else if (session.stream) {
          pc.addTrack(microphone, session.stream);
        }
        if (pc.signalingState === "stable") {
          peer.makingOffer = true;
          try {
            const offer = await pc.createOffer();
            if (current.current !== session || session.peers.get(id) !== peer) return;
            await pc.setLocalDescription(offer);
            const sdp = pc.localDescription?.sdp;
            if (sdp && current.current === session && session.peers.get(id) === peer) {
              transport.current({ type: "voice_signal", to: id, signal: { description: { type: "offer", sdp } } });
            }
          } finally {
            peer.makingOffer = false;
          }
        }
      }).catch(() => {
        if (current.current !== session || session.peers.get(id) !== peer) return;
        peer.failed = true;
        updatePeerState();
      });
    }
  }, [updatePeerState]);

  const setSpeakerOn = useCallback((next: boolean) => {
    desiredSpeakerRef.current = next;
    setSpeakerOnState(next);
    setError(undefined);
    if (next) ensureAudioContext();
    const session = current.current;
    if (session) {
      session.speakerOn = next;
      session.peers.forEach((peer, id) => {
        if (peer.audio) peer.audio.muted = !next;
        if (next) playPeer(session, id, peer);
        else if (peer.audioBlocked) peer.audioBlocked = false;
      });
      updatePeerState();
      if (!next && !session.micOn) {
        disposeSession(true, false);
        setStatus("off");
        return;
      }
      if (next && !session.announced && connectedRef.current && typeof RTCPeerConnection !== "undefined") {
        announceSession(session);
      }
    } else if (next && connectedRef.current && typeof RTCPeerConnection !== "undefined") {
      const created = ensureSession();
      created.speakerOn = true;
      announceSession(created);
    }
  }, [announceSession, disposeSession, ensureAudioContext, ensureSession, playPeer, updatePeerState]);

  const setMicOn = useCallback(async (next: boolean) => {
    setError(undefined);
    if (!next) {
      desiredMicRef.current = false;
      setMicOnState(false);
      setLocalSpeaking(false);
      const session = current.current;
      if (!session) return;
      session.micOn = false;
      if (session.track) session.track.enabled = false;
      if (!session.speakerOn) {
        // Neither listening nor speaking — release mic hardware and leave voice roster cleanly.
        disposeSession(true, false);
        setStatus("off");
        return;
      }
      if (session.announced) transport.current({ type: "voice_mute", muted: true });
      return;
    }

    if (!connectedRef.current) {
      setError("Wait for the table to finish connecting before turning on your mic.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      setError("Microphone voice requires a browser with microphone support on HTTPS.");
      return;
    }

    const session = ensureSession();
    if (session.requestingMic) return;
    ensureAudioContext();

    // Fast path: microphone already granted and live — unmute immediately.
    if (session.track && session.track.readyState === "live") {
      desiredMicRef.current = true;
      session.micOn = true;
      session.track.enabled = true;
      setMicOnState(true);
      if (session.announced) transport.current({ type: "voice_mute", muted: false });
      else announceSession(session);
      return;
    }

    // First tap: request browser microphone permission and join/upgrade room audio automatically.
    session.requestingMic = true;
    setMicBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      if (current.current !== session) {
        stream.getTracks().forEach(mediaTrack => mediaTrack.stop());
        return;
      }
      const microphone = stream.getAudioTracks()[0];
      if (!microphone) {
        stream.getTracks().forEach(mediaTrack => mediaTrack.stop());
        setError("No microphone was found on this device.");
        return;
      }
      releaseMic(session);
      session.stream = stream;
      session.track = microphone;
      session.localMeter = createMeter(stream);
      desiredMicRef.current = true;
      session.micOn = true;
      microphone.enabled = true;
      microphone.onended = () => {
        if (current.current !== session || session.track !== microphone) return;
        desiredMicRef.current = false;
        session.micOn = false;
        releaseMic(session);
        setMicOnState(false);
        setLocalSpeaking(false);
        if (session.announced) transport.current({ type: "voice_mute", muted: true });
        setError("Your microphone disconnected. Tap the mic to reconnect.");
      };
      setTrack(microphone);
      setMicOnState(true);

      if (session.announced) {
        transport.current({ type: "voice_mute", muted: false });
        upgradePeersWithMic(session, microphone);
      } else {
        announceSession(session);
      }
    } catch (cause) {
      // Keep speaker / listen-only mode working even when microphone permission is denied!
      desiredMicRef.current = false;
      session.micOn = false;
      setMicOnState(false);
      setError(microphoneError(cause));
    } finally {
      session.requestingMic = false;
      setMicBusy(false);
    }
  }, [announceSession, createMeter, disposeSession, ensureAudioContext, ensureSession, releaseMic, upgradePeersWithMic]);

  const toggleMic = useCallback(() => {
    void setMicOn(!micOn);
  }, [micOn, setMicOn]);

  const toggleSpeaker = useCallback(() => {
    setSpeakerOn(!speakerOn);
  }, [setSpeakerOn, speakerOn]);

  const clearError = useCallback(() => setError(undefined), []);

  return {
    status,
    speakerOn,
    micOn,
    micBusy,
    muted: !micOn,
    peers,
    track,
    audioBlocked,
    localSpeaking,
    remoteSpeaking,
    toggleMic,
    toggleSpeaker,
    setMicOn,
    setSpeakerOn,
    enableAudio,
    leave,
    clearError,
    error: error ?? (peerFailed ? "Audio could not connect to one or more players on this network." : undefined)
  };
}
