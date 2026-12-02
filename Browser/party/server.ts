import { Server, routePartykitRequest } from "partyserver";
import type { Connection, ConnectionContext } from "partyserver";
import { hindiText } from "../src/network/protocol";
import type { BotChatEntry, BotChatRequest, ClientMessage, ServerMessage, VoiceClientMessage, VoicePeer, VoiceSignal } from "../src/network/protocol";
import { generateBotReply, readBotChat } from "./botChat";
import { botGameReply } from "./botGameVoice";
import { bytesToDataUrl, canSynthesizeOnServer, collectStreamBytes, INLINE_AUDIO_MAX_BYTES, RoomVoiceClipCache, synthesizeBotSpeechStream } from "./botSpeech";
import { RoomTableStory } from "./tableStory";
import { readVoiceTranscribe, transcribeVoiceClip } from "./voiceTranscribe";
import { SavedRoom } from "./roomStore";
import {serveUnityChunks} from './chunkedAssets';
import {hasBotDecision,chooseBotAction,botThinkDelay} from './botRunner';
import {randomIndex} from '../src/network/random';
import {prepareMoveCards} from '../src/network/cardDraws';
import {reduceGame} from '../src/engine/reducer';
import type {GameAction, GameState} from '../src/engine/types';
import {projectCityState, WHEEL_SECTIONS} from '../src/engine/mayor';

interface SeatConnection { seat?: string; voice?: { muted: boolean } }
const isPrivateTax = (action?: GameAction) => action?.type === "CITY_PAY_TAX" || action?.type === "CITY_DEFER_TAX";
const privateCityActor = (action?: GameAction) => action?.type === "CITY_FUND_YOURSELF" ? action.playerId : undefined;
function withCityDraw(action: GameAction | undefined): GameAction | undefined {
  if (action?.type === "GANGSTER_ARREST") return { ...action, die: randomIndex(6) + 1 };
  return action?.type === "CITY_SPIN"
    ? { ...action, section: randomIndex(WHEEL_SECTIONS.length), prizeRoll: randomIndex(100) }
    : action;
}

function readVoiceSignal(value: unknown): VoiceSignal | undefined {
  if (!value || typeof value !== "object") return;
  if ("description" in value && value.description && typeof value.description === "object") {
    const { type, sdp } = value.description as Partial<{ type: unknown; sdp: unknown }>;
    if ((type === "offer" || type === "answer") && typeof sdp === "string" && sdp.length < 32_768) {
      return { description: { type, sdp } };
    }
  }
  if ("candidate" in value && value.candidate && typeof value.candidate === "object") {
    const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = value.candidate as Partial<{
      candidate: unknown; sdpMid: unknown; sdpMLineIndex: unknown; usernameFragment: unknown;
    }>;
    if (typeof candidate !== "string" || candidate.length > 4096) return;
    return { candidate: {
      candidate,
      sdpMid: typeof sdpMid === "string" ? sdpMid.slice(0, 80) : null,
      sdpMLineIndex: typeof sdpMLineIndex === "number" && Number.isInteger(sdpMLineIndex) ? sdpMLineIndex : null,
      usernameFragment: typeof usernameFragment === "string" ? usernameFragment.slice(0, 80) : null
    } };
  }
}

const asClientMessage = (raw: string): ClientMessage | undefined => {
  try {
    const parsed = JSON.parse(raw) as Partial<ClientMessage>;
    if (parsed.type === "sync") return { type: "sync" };
    if (parsed.type === "bot_chat") return readBotChat(parsed);
    if (parsed.type === "voice_transcribe") return readVoiceTranscribe(parsed);
    if (parsed.type === "voice_join" || parsed.type === "voice_mute") {
      return typeof parsed.muted === "boolean" ? { type: parsed.type, muted: parsed.muted } : undefined;
    }
    if (parsed.type === "voice_leave") return { type: "voice_leave" };
    if (parsed.type === "voice_signal") {
      const signal = readVoiceSignal(parsed.signal);
      return typeof parsed.to === "string" && parsed.to.length <= 100 && signal
        ? { type: "voice_signal", to: parsed.to, signal } : undefined;
    }
    if (parsed.type !== "action" || !parsed.action || typeof parsed.action !== "object") {
      return undefined;
    }
    return parsed as ClientMessage;
  } catch {
    return undefined;
  }
};

interface Env { Main: DurableObjectNamespace<GameRoom>; ASSETS: Fetcher; AI?: Ai; GEMINI_API_KEY?: string }

export class GameRoom extends Server<Env> {
  static options = { hibernate: true };
  private room!: SavedRoom;
  private botReplyPending = false;
  private lastGameVoice = 0;
  private recentBotQuestions = new Map<string, number>();
  private lastTranscribeAt = new Map<string, number>();
  private tableStory = new RoomTableStory();
  private voiceClips = new RoomVoiceClipCache();

  async onStart() {
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.room = new SavedRoom(this.ctx.storage, this.name.toUpperCase());
    await this.room.load();
  }

  async onConnect(connection: Connection<SeatConnection>, context: ConnectionContext) {
    const seat = new URL(context.request.url).searchParams.get("seat") ?? undefined;
    connection.setState({ seat });
    this.sendState(connection, this.room.state);
    await this.scheduleBot();
  }

  onClose(connection: Connection<SeatConnection>) {
    if (connection.state?.voice) this.publishVoiceRoster(connection.id);
    // Complete the close handshake so a reload does not leave a half-open socket.
    connection.close(1000, "Leaving table");
  }

  private async scheduleBot(previous?:GameState){
    if(!this.room.state.players.some(player=>player.bot))return;
    const connected=[...this.getConnections()].some(connection=>connection.readyState===1);
    if(!connected||!hasBotDecision(this.room.state)){await this.ctx.storage.deleteAlarm();return;}
    if(await this.ctx.storage.getAlarm()===null)
      await this.ctx.storage.setAlarm(Date.now()+botThinkDelay(previous,this.room.state,randomIndex(600)));
  }

  async onAlarm(){
    if(![...this.getConnections()].some(connection=>connection.readyState===1))return;
    const previous=this.room.state;
    let action: GameAction | undefined;
    const state=await this.room.apply(current => {
      const candidate = withCityDraw(chooseBotAction(current));
      if (!candidate) return undefined;
      const preview = reduceGame(current, candidate);
      if (preview.notice) {
        console.error('AI decision rejected', candidate.type, preview.notice);
        return undefined;
      }
      action = candidate;
      return candidate;
    });
    if (!action) return;
    if (state !== previous) {
      this.publishState(state, undefined, undefined, isPrivateTax(action) ? previous : undefined, privateCityActor(action));
      this.announceGameVoice(previous, state, action);
    }
    await this.scheduleBot(previous);
  }

  async onMessage(sender: Connection<SeatConnection>, message: string | ArrayBuffer) {
    if (message === "ping") { sender.send("pong"); return; }
    if (typeof message !== "string") {
      this.send(sender, { type: "error", message: "Game actions must be JSON." });
      return;
    }
    const incoming = asClientMessage(message);
    if (!incoming) {
      this.send(sender, { type: "error", message: "That action could not be read." });
      return;
    }

    if (incoming.type === "sync") { this.sendState(sender, this.room.state); return; }
    if (incoming.type === "bot_chat") {
      await this.replyToBotChat(sender, incoming);
      return;
    }
    if (incoming.type === "voice_transcribe") {
      await this.handleVoiceTranscribe(sender, incoming);
      return;
    }
    if (incoming.type !== "action") {
      this.handleVoiceMessage(sender, incoming);
      return;
    }
    try {
      const previous=this.room.state;
      const action = incoming.action;
      if (action.type === "CITY_FUND_YOURSELF" && sender.state?.seat !== action.playerId) {
        this.sendState(sender, previous, incoming.id);
        return;
      }
      const state = await this.room.apply(current => prepareMoveCards(current, withCityDraw(action) ?? action), incoming.id);
      if (action.type === "JOIN" && state.players.some(player => player.id === action.player.id)) sender.setState({ ...sender.state, seat: action.player.id });
      this.publishState(state, sender.id, incoming.id, isPrivateTax(action) ? previous : undefined, privateCityActor(action));
      if (state !== previous) this.announceGameVoice(previous, state, action);
      await this.scheduleBot(previous);
    } catch (error) {
      console.error("Room checkpoint failed", error);
      this.send(sender, { type: "error", message: "Could not save this move yet. Reconnecting to retry safely.", id: incoming.id, retryable: true });
    }
  }

  private voiceConnections(excluded?: string) {
    const seats = new Set(this.room.state.players.filter(player => !player.bot).map(player => player.id));
    return [...this.getConnections<SeatConnection>()].filter(link =>
      link.id !== excluded && link.readyState === 1 && link.state?.voice && link.state.seat && seats.has(link.state.seat)
    );
  }

  private publishVoiceRoster(excluded?: string) {
    const connections = this.voiceConnections(excluded);
    const peers: VoicePeer[] = connections.map(link => ({
      id: link.id, playerId: link.state!.seat!, muted: link.state!.voice!.muted
    }));
    for (const link of connections) this.send(link, { type: "voice_roster", self: link.id, peers });
  }

  private handleVoiceMessage(sender: Connection<SeatConnection>, message: VoiceClientMessage) {
    const seat = sender.state?.seat;
    if (!seat || !this.room.state.players.some(player => player.id === seat && !player.bot)) return;
    if (message.type === "voice_join") {
      sender.setState({ seat, voice: { muted: message.muted } });
      this.publishVoiceRoster();
      return;
    }
    if (!sender.state?.voice) return;
    if (message.type === "voice_leave") {
      sender.setState({ seat });
      this.publishVoiceRoster();
    } else if (message.type === "voice_mute") {
      sender.setState({ seat, voice: { muted: message.muted } });
      this.publishVoiceRoster();
    } else {
      const recipient = this.voiceConnections(sender.id).find(link => link.id === message.to);
      if (recipient) this.send(recipient, { type: "voice_signal", from: sender.id, signal: message.signal });
    }
  }

  private attachVoiceClip(entry: BotChatEntry): BotChatEntry {
    const hasAi = Boolean(this.env.AI);
    const hasGemini = Boolean(this.env.GEMINI_API_KEY);
    const audioLang = entry.language ?? (hindiText(entry.reply) ? "hi-IN" : "en-IN");
    if (!canSynthesizeOnServer(entry.reply, hasAi, hasGemini)) return entry;
    this.voiceClips.register(entry.requestId, {
      botId: entry.botId,
      text: entry.reply,
      language: audioLang,
      tone: entry.tone,
    });
    return {
      ...entry,
      audioPath: `/parties/main/${encodeURIComponent(this.name)}?voice=${encodeURIComponent(entry.requestId)}`,
      audioLanguage: audioLang,
    };
  }

  async onRequest(request: Request): Promise<Response> {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Range",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    const clipId = url.searchParams.get("voice");
    if (request.method !== "GET" || !clipId) {
      return new Response("Not found", { status: 404, headers: cors });
    }
    const clip = this.voiceClips.getClip(clipId);
    if (!clip) return new Response("Voice clip expired", { status: 404, headers: cors });

    const cached = this.voiceClips.getCachedAudio(clip);
    if (cached) {
      return new Response(cached.bytes, {
        status: 200,
        headers: {
          ...cors,
          "Content-Type": cached.contentType,
          "Content-Length": String(cached.bytes.byteLength),
          "Accept-Ranges": "none",
          "Cache-Control": "private, max-age=30",
        },
      });
    }

    const result = await synthesizeBotSpeechStream(clip, {
      ai: this.env.AI as unknown as { run(model: string, input: Record<string, unknown>, options?: { returnRawResponse?: boolean }): Promise<unknown> } | undefined,
      geminiApiKey: this.env.GEMINI_API_KEY,
    });
    if (!result) return new Response("Voice synthesis unavailable", { status: 503, headers: cors });

    if ("bytes" in result) {
      this.voiceClips.saveCachedAudio(clip, result.bytes, result.contentType);
      return new Response(result.bytes, {
        status: 200,
        headers: {
          ...cors,
          "Content-Type": result.contentType,
          "Content-Length": String(result.bytes.byteLength),
          "Accept-Ranges": "none",
          "Cache-Control": "private, max-age=30",
        },
      });
    }

    const [clientStream, cacheStream] = result.stream.tee();
    this.ctx.waitUntil(
      collectStreamBytes(cacheStream)
        .then(bytes => this.voiceClips.saveCachedAudio(clip, bytes, result.contentType))
        .catch(() => undefined),
    );
    return new Response(clientStream, {
      status: 200,
      headers: { ...cors, "Content-Type": result.contentType, "Cache-Control": "no-store" },
    });
  }

  private announceGameVoice(previous: GameState, state: GameState, action: GameAction) {
    const { auctionClosed } = this.tableStory.recordAction(previous, state, action);
    const comment = botGameReply(previous, state, action, { story: this.tableStory, auctionClosed });
    if (!comment || (!comment.priority && (this.botReplyPending || Date.now() - this.lastGameVoice < 8_000))) return;
    const listeners = this.voiceConnections();
    if (!listeners.length) return;
    this.lastGameVoice = Date.now();
    const entry = this.attachVoiceClip(comment.entry);
    for (const link of listeners) this.send(link, { type: "bot_chat_reply", entry });
  }

  private async attachVoiceClipInline(entry: BotChatEntry): Promise<BotChatEntry> {
    const withPath = this.attachVoiceClip(entry);
    if (!withPath.audioPath) return withPath;
    const clip = this.voiceClips.getClip(entry.requestId);
    if (!clip) return withPath;
    const cached = this.voiceClips.getCachedAudio(clip);
    if (cached && cached.bytes.byteLength <= INLINE_AUDIO_MAX_BYTES) {
      return { ...withPath, audioDataUrl: bytesToDataUrl(cached.bytes, cached.contentType) };
    }
    try {
      const result = await synthesizeBotSpeechStream(clip, {
        ai: this.env.AI as unknown as { run(model: string, input: Record<string, unknown>, options?: { returnRawResponse?: boolean }): Promise<unknown> } | undefined,
        geminiApiKey: this.env.GEMINI_API_KEY,
      });
      if (result && "bytes" in result) {
        this.voiceClips.saveCachedAudio(clip, result.bytes, result.contentType);
        if (result.bytes.byteLength <= INLINE_AUDIO_MAX_BYTES) {
          return { ...withPath, audioDataUrl: bytesToDataUrl(result.bytes, result.contentType) };
        }
      }
    } catch {
      // Keep audioPath fallback if inline synthesis fails.
    }
    return withPath;
  }

  private async replyToBotChat(sender: Connection<SeatConnection>, request: BotChatRequest) {
    const fail = (message: string) => {
      if (sender.readyState === 1) this.send(sender, { type: "bot_chat_error", requestId: request.requestId, message });
    };
    const state = this.room.state, ai = this.env.AI;
    const player = state.players.find(p => p.id === sender.state?.seat && !p.bot);
    const bot = state.players.find(p => p.id === request.botId && p.bot && !p.bankrupt);
    if (!player || !bot) { fail("Choose an AI player at your table."); return; }
    if (!ai) { fail("AI conversation is unavailable right now."); return; }
    if (this.botReplyPending) { fail("An AI player is answering. Try again in a moment."); return; }

    // Deduplicate identical prompts within 4.5s (e.g. if two microphones in the same room pick up the same line).
    const now = Date.now();
    const dedupKey = `${bot.id}:${request.text.trim().toLowerCase().replace(/\s+/g, " ")}`;
    for (const [key, at] of this.recentBotQuestions) {
      if (now - at > 6_000) this.recentBotQuestions.delete(key);
    }
    const previousAt = this.recentBotQuestions.get(dedupKey);
    if (previousAt && now - previousAt < 4_500) {
      fail("Already answered.");
      return;
    }
    this.recentBotQuestions.set(dedupKey, now);

    this.botReplyPending = true;
    try {
      // Inference stays outside the saved move queue and the deterministic rules engine.
      const { reply, tone } = await generateBotReply(ai, state, bot, request, this.tableStory.snapshotForBot(bot.id));
      this.tableStory.recordSpokenTurn(state, player.id, bot.id, request.text, reply);
      const entry: BotChatEntry = await this.attachVoiceClipInline({
        requestId: request.requestId, botId: bot.id, playerId: player.id, question: request.text, reply, tone,
        language: hindiText(reply) ? "hi-IN" : request.language
      });
      const seats = new Set(this.room.state.players.filter(p => !p.bot).map(p => p.id));
      for (const link of this.getConnections<SeatConnection>()) {
        if (link.readyState === 1 && link.state?.seat && seats.has(link.state.seat)) this.send(link, { type: "bot_chat_reply", entry });
      }
    } catch {
      fail("The AI player couldn't answer right now. The game is still available.");
    } finally {
      this.botReplyPending = false;
    }
  }

  private async handleVoiceTranscribe(sender: Connection<SeatConnection>, request: Extract<ClientMessage, { type: "voice_transcribe" }>) {
    const empty = () => {
      if (sender.readyState === 1) this.send(sender, { type: "voice_transcript", requestId: request.requestId, text: "" });
    };
    const seat = sender.state?.seat;
    const ai = this.env.AI;
    if (!ai || !seat || !this.room.state.players.some(player => player.id === seat && !player.bot)) {
      empty();
      return;
    }
    const now = Date.now();
    const prev = this.lastTranscribeAt.get(sender.id) ?? 0;
    if (now - prev < 550) {
      empty();
      return;
    }
    this.lastTranscribeAt.set(sender.id, now);
    try {
      const { text, language } = await transcribeVoiceClip(ai, request, this.room.state.botLanguage);
      if (sender.readyState === 1) {
        this.send(sender, { type: "voice_transcript", requestId: request.requestId, text, language });
      }
    } catch {
      empty();
    }
  }

  private publishState(state: GameState, senderId?: string, ackId?: string, privatePrevious?: GameState, privateActor?: string) {
    if (!state.mayor) {
      this.broadcast(JSON.stringify({ type: "state", state, ackId, botChat: this.env.AI ? true : undefined, voiceChat: true } satisfies ServerMessage));
      return;
    }
    for (const link of this.getConnections<SeatConnection>()) {
      if (link.readyState !== 1 || privateActor && link.id !== senderId && link.state?.seat !== privateActor) continue;
      const seat = link.state?.seat;
      const view = projectCityState(state, seat);
      if (link.id !== senderId && privatePrevious &&
          JSON.stringify({ ...view, nextEventId: 0 }) === JSON.stringify({ ...projectCityState(privatePrevious, seat), nextEventId: 0 })) continue;
      this.send(link, { type: "state", state: view, ackId: link.id === senderId ? ackId : undefined, botChat: this.env.AI ? true : undefined, voiceChat: true });
    }
  }

  private sendState(connection: Connection<SeatConnection>, state: GameState, ackId?: string) {
    this.send(connection, { type: "state", state: projectCityState(state, connection.state?.seat), ackId, botChat: this.env.AI ? true : undefined, voiceChat: true });
  }

  private send(connection: Connection, message: ServerMessage) {
    connection.send(JSON.stringify(message));
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const partyResponse = await routePartykitRequest(request, env);
    if (partyResponse) return partyResponse;

    const path = new URL(request.url).pathname;
    if(path.endsWith('.data.gz')){const chunked=await serveUnityChunks(request,env.ASSETS);if(chunked)return chunked;}
    const asset = await env.ASSETS.fetch(request);
    const unityContentType = path.endsWith(".wasm.gz") ? "application/wasm"
      : path.endsWith(".framework.js.gz") ? "application/javascript"
      : path.endsWith(".data.gz") ? "application/gzip" : undefined;
    if (!unityContentType || asset.status !== 200 || asset.headers.get("Content-Type")?.includes("text/html")) return asset;

    // Unity's files are already gzip-compressed, so preserve those bytes and label them for the browser.
    const headers = new Headers(asset.headers);
    headers.set("Content-Encoding", "gzip");
    headers.set("Content-Type", unityContentType);
    return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers, encodeBody: "manual" });
  }
} satisfies ExportedHandler<Env>;
