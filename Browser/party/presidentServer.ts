import { Server, routePartykitRequest } from "partyserver";
import type { Connection } from "partyserver";
import { applyPresidentAction, createPresidentRoom, viewPresidentRoom } from "../src/president/engine";
import type { PlayerCommand, PresidentSnapshot, PresidentState } from "../src/president/engine";

interface Env { President: DurableObjectNamespace<PresidentRoom> }
interface SeatConnection { playerId: string }
interface Checkpoint {
  state: PresidentState;
  seats: Record<string, string>;
}

type Hello = { type: "hello"; token: string; name?: string; create?: boolean };
type ClientMessage = Hello | { type: "command"; round: number; command: PlayerCommand };
type ServerMessage =
  | { type: "state"; state: PresidentSnapshot; you: string; now: number }
  | { type: "error"; message: string; fatal?: boolean };

const CHECKPOINT_KEY = "president-checkpoint-v1";
const ROOM_PATH = /^\/parties\/president\/[A-Z]{6}$/;
const SEAT_TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function parseMessage(raw: string | ArrayBuffer): ClientMessage | undefined {
  if (typeof raw !== "string" || raw.length > 2048) return;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || !("type" in data)) return;
    if (data.type === "hello") {
      if (!("token" in data) || typeof data.token !== "string" || !SEAT_TOKEN.test(data.token)) return;
      if ("name" in data && (typeof data.name !== "string" || data.name.trim().length > 24)) return;
      if ("create" in data && typeof data.create !== "boolean") return;
      return data as Hello;
    }
    if (data.type === "command" && "round" in data && typeof data.round === "number" &&
      Number.isSafeInteger(data.round) && data.round >= 0 && "command" in data &&
      data.command && typeof data.command === "object") {
      // The engine checks the rules and fields of each command before applying it.
      return data as ClientMessage;
    }
  } catch {
    return undefined;
  }
}

export class PresidentRoom extends Server<Env> {
  static options = { hibernate: true };
  private checkpoint?: Checkpoint;
  private pending = Promise.resolve();

  async onStart() {
    this.checkpoint = await this.ctx.storage.get<Checkpoint>(CHECKPOINT_KEY);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private enqueue(work: () => Promise<void>) {
    const result = this.pending.then(work);
    this.pending = result.catch(() => undefined);
    return result;
  }

  private send(connection: Connection<SeatConnection>, message: ServerMessage) {
    if (connection.readyState !== WebSocket.OPEN) return;
    try {
      connection.send(JSON.stringify(message));
    } catch {
      // A departing browser can resume from the last persisted state.
    }
  }

  private reject(connection: Connection<SeatConnection>, message: string, fatal = false) {
    this.send(connection, { type: "error", message, ...(fatal ? { fatal } : {}) });
    if (fatal && connection.readyState === WebSocket.OPEN) connection.close(1008, "Seat unavailable");
  }

  private sendState(connection: Connection<SeatConnection>, state: PresidentState) {
    const playerId = connection.state?.playerId;
    if (playerId) {
      this.send(connection, { type: "state", state: viewPresidentRoom(state, playerId), you: playerId, now: Date.now() });
    }
  }

  private publish(state: PresidentState) {
    for (const connection of this.getConnections<SeatConnection>()) this.sendState(connection, state);
  }

  private async save(checkpoint: Checkpoint) {
    const before = this.checkpoint?.state.deadline ?? null;
    const after = checkpoint.state.deadline;
    // Keep the timer and checkpoint together, even if the object wakes on another instance.
    await this.ctx.storage.transaction(async transaction => {
      await transaction.put(CHECKPOINT_KEY, checkpoint);
      if (before !== after) {
        if (after === null) await transaction.deleteAlarm();
        else await transaction.setAlarm(after);
      }
    });
    this.checkpoint = checkpoint;
  }

  private async advanceDeadline(now: number) {
    const checkpoint = this.checkpoint;
    const deadline = checkpoint?.state.deadline;
    if (!checkpoint || deadline == null || deadline > now) return;
    const { state } = applyPresidentAction(checkpoint.state, { type: "timeout" }, now);
    if (state === checkpoint.state) return;
    await this.save({ ...checkpoint, state });
    this.publish(state);
  }

  async onAlarm() {
    await this.enqueue(async () => {
      const now = Date.now();
      const deadline = this.checkpoint?.state.deadline;
      // An alarm already dispatched for a previous round may still arrive.
      if (deadline != null && deadline > now) await this.ctx.storage.setAlarm(deadline);
      else await this.advanceDeadline(now);
    });
  }

  private async admit(connection: Connection<SeatConnection>, hello: Hello) {
    const currentSeat = connection.state?.playerId;
    const savedSeat = this.checkpoint?.seats[hello.token];
    if (currentSeat && savedSeat !== currentSeat) return this.reject(connection, "This connection already has a seat.", true);
    if (savedSeat && this.checkpoint) {
      await this.advanceDeadline(Date.now());
      connection.setState({ playerId: savedSeat });
      this.sendState(connection, this.checkpoint.state);
      return;
    }

    if (hello.create && this.checkpoint) return this.reject(connection, "That room code is already in use. Create another room.", true);
    if (!hello.create && !this.checkpoint) return this.reject(connection, "No room with that code was found.", true);
    const name = hello.name?.trim();
    if (!name) return this.reject(connection, "Enter your name to join this room.", true);

    const now = Date.now();
    await this.advanceDeadline(now);
    const previous = this.checkpoint?.state ?? createPresidentRoom(this.name);
    const playerId = crypto.randomUUID();
    const { state, error } = applyPresidentAction(previous, { type: "join", playerId, name }, now);
    if (error) return this.reject(connection, error, true);

    await this.save({ state, seats: { ...this.checkpoint?.seats, [hello.token]: playerId } });
    connection.setState({ playerId });
    this.publish(state);
  }

  async onMessage(connection: Connection<SeatConnection>, raw: string | ArrayBuffer) {
    const message = parseMessage(raw);
    await this.enqueue(async () => {
      if (connection.readyState !== WebSocket.OPEN) return;
      if (!message) return this.reject(connection, "This message could not be read.", !connection.state?.playerId);
      if (message.type === "hello") return this.admit(connection, message);
      const playerId = connection.state?.playerId;
      if (!playerId || !this.checkpoint) return this.reject(connection, "Join the room before sending commands.", true);

      const now = Date.now();
      await this.advanceDeadline(now);
      const checkpoint = this.checkpoint;
      if (message.round !== checkpoint.state.round) {
        this.sendState(connection, checkpoint.state);
        return this.reject(connection, "That round has already closed.");
      }
      const { state, error } = applyPresidentAction(
        checkpoint.state, { type: "command", playerId, round: message.round, command: message.command }, now
      );
      if (state !== checkpoint.state) {
        await this.save({ ...checkpoint, state });
        this.publish(state);
      } else if (!error) {
        this.sendState(connection, state);
      }
      if (error) this.reject(connection, error);
    }).catch(error => {
      console.error("President room could not save a change", error);
      this.reject(connection, "The room could not save that change. Try again.", message?.type === "hello");
    });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === "GET" && (pathname === "/" || pathname === "/health")) {
      return Response.json({ game: "president", ready: true });
    }
    if (!ROOM_PATH.test(pathname)) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("A WebSocket is required.", { status: 426 });
    }
    return await routePartykitRequest(request, env) ?? new Response("Not found", { status: 404 });
  }
} satisfies ExportedHandler<Env>;
