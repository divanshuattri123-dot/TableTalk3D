import { Server, routePartykitRequest } from "partyserver";
import type { Connection, ConnectionContext } from "partyserver";
import type { BotChatRequest, ClientMessage, ServerMessage } from "../src/network/protocol";
import { generateBotReply, readBotChat } from "./botChat";
import { SavedRoom } from "./roomStore";
import {serveUnityChunks} from './chunkedAssets';
import {hasBotDecision,chooseBotAction,botThinkDelay} from './botRunner';
import {randomIndex} from '../src/network/random';
import {prepareMoveCards} from '../src/network/cardDraws';
import {reduceGame} from '../src/engine/reducer';
import type {GameAction, GameState} from '../src/engine/types';
import {projectCityState, WHEEL_SECTIONS} from '../src/engine/mayor';

interface SeatConnection { seat?: string }
const isPrivateTax = (action?: GameAction) => action?.type === "CITY_PAY_TAX" || action?.type === "CITY_DEFER_TAX";
const privateCityActor = (action?: GameAction) => action?.type === "CITY_FUND_YOURSELF" ? action.playerId : undefined;
function withCityDraw(action: GameAction | undefined): GameAction | undefined {
  if (action?.type === "GANGSTER_ARREST") return { ...action, die: randomIndex(6) + 1 };
  return action?.type === "CITY_SPIN"
    ? { ...action, section: randomIndex(WHEEL_SECTIONS.length), prizeRoll: randomIndex(100) }
    : action;
}

const asClientMessage = (raw: string): ClientMessage | undefined => {
  try {
    const parsed = JSON.parse(raw) as Partial<ClientMessage>;
    if (parsed.type === "sync") return { type: "sync" };
    if (parsed.type === "bot_chat") return readBotChat(parsed);
    if (parsed.type !== "action" || !parsed.action || typeof parsed.action !== "object") {
      return undefined;
    }
    return parsed as ClientMessage;
  } catch {
    return undefined;
  }
};

interface Env { Main: DurableObjectNamespace<GameRoom>; ASSETS: Fetcher; AI?: Ai }

export class GameRoom extends Server<Env> {
  static options = { hibernate: true };
  private room!: SavedRoom;
  private botReplyPending = false;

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

  onClose(connection: Connection) {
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
    if(state!==previous)this.publishState(state, undefined, undefined, isPrivateTax(action) ? previous : undefined, privateCityActor(action));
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
    try {
      const previous=this.room.state;
      const action = incoming.action;
      if (action.type === "CITY_FUND_YOURSELF" && sender.state?.seat !== action.playerId) {
        this.sendState(sender, previous, incoming.id);
        return;
      }
      const state = await this.room.apply(current => prepareMoveCards(current, withCityDraw(action) ?? action), incoming.id);
      if (action.type === "JOIN" && state.players.some(player => player.id === action.player.id)) sender.setState({ seat: action.player.id });
      this.publishState(state, sender.id, incoming.id, isPrivateTax(action) ? previous : undefined, privateCityActor(action));
      await this.scheduleBot(previous);
    } catch (error) {
      console.error("Room checkpoint failed", error);
      this.send(sender, { type: "error", message: "Could not save this move yet. Reconnecting to retry safely.", id: incoming.id, retryable: true });
    }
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

    this.botReplyPending = true;
    try {
      // Inference stays outside the saved move queue and the deterministic rules engine.
      const reply = await generateBotReply(ai, state, bot, request);
      const entry = { requestId: request.requestId, botId: bot.id, playerId: player.id, question: request.text, reply };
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

  private publishState(state: GameState, senderId?: string, ackId?: string, privatePrevious?: GameState, privateActor?: string) {
    if (!state.mayor) {
      this.broadcast(JSON.stringify({ type: "state", state, ackId, botChat: this.env.AI ? true : undefined } satisfies ServerMessage));
      return;
    }
    for (const link of this.getConnections<SeatConnection>()) {
      if (link.readyState !== 1 || privateActor && link.id !== senderId && link.state?.seat !== privateActor) continue;
      const seat = link.state?.seat;
      const view = projectCityState(state, seat);
      if (link.id !== senderId && privatePrevious &&
          JSON.stringify({ ...view, nextEventId: 0 }) === JSON.stringify({ ...projectCityState(privatePrevious, seat), nextEventId: 0 })) continue;
      this.send(link, { type: "state", state: view, ackId: link.id === senderId ? ackId : undefined, botChat: this.env.AI ? true : undefined });
    }
  }

  private sendState(connection: Connection<SeatConnection>, state: GameState, ackId?: string) {
    this.send(connection, { type: "state", state: projectCityState(state, connection.state?.seat), ackId, botChat: this.env.AI ? true : undefined });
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
