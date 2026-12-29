import { DurableObject } from "cloudflare:workers";
import { advance, collect, collisions, finish, smallerTeam, start } from "./game";
import { pickups, type Play, type Point, shieldTime, capacity, roomPattern, tick, type Player, type Update } from "../protocol";

export default {
  fetch(request, _env, ctx) {
    const url = new URL(request.url);
    const room = url.searchParams.get("room") ?? "";
    if (url.pathname !== "/socket" || !roomPattern.test(room)) {
      return new Response("Unknown room", { status: 404 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket required", { status: 426 });
    }
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return new Response(null, { status: 403 });
    return ctx.exports.Room.getByName(room).fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class Room extends DurableObject {
  private players = new Map<WebSocket, Player>();
  private inputs = new Map<Player, { held: number; until: number; pending: boolean; boost: boolean }>();
  private returns = pickups.map(() => 0);
  private moving = false;
  private match = start([], 0);
  private timer?: ReturnType<typeof setTimeout>;
  private nextId = 1;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    for (const socket of ctx.getWebSockets()) {
      if (socket.readyState === WebSocket.OPEN) {
        const player: Player = socket.deserializeAttachment();
        this.players.set(socket, player);
        // Resume numbering above active cursors after hibernation.
        if (Number.isSafeInteger(Number(player.id))) {
          this.nextId = Math.max(this.nextId, Number(player.id) + 1);
        }
      }
    }
    if (this.players.size > 1) this.restart();
  }

  private restart() {
    const roster = [...this.players.values()];
    this.returns.fill(0);
    this.match = start(roster, Date.now());
    this.sync();
    this.schedule();
  }

  private schedule() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    if (!this.match.ends) return;
    this.timer = setTimeout(() => {
      if (this.match.phase === "over") return this.restart();
      finish(this.match, [...this.players.values()], Date.now());
      this.sync();
      this.schedule();
    }, Math.max(0, this.match.ends - Date.now()));
  }

  private sync(plays?: Play[]) {
    for (const [socket, p] of this.players) socket.serializeAttachment(p);
    this.broadcast({ type: "match", match: this.match, returns: this.returns, now: Date.now(),
      players: [...this.players.values()], plays });
  }

  fetch(request: Request) {
    const [client, socket] = Object.values(new WebSocketPair());
    const response = new Response(null, { status: 101, webSocket: client });
    if (this.players.size >= capacity) {
      // Browsers hide failed upgrade response bodies. Tell the client why it can't join.
      socket.accept();
      socket.send(JSON.stringify({ type: "full" } satisfies Update));
      socket.close(4001, "Room full");
      return response;
    }

    const player: Player = {
      team: smallerTeam([...this.players.values()]),
      id: String(this.nextId++),
      windows: new URL(request.url).searchParams.get("cursor") === "win",
      x: 0.1 + Math.random() * 0.8,
      y: 0.1 + Math.random() * 0.8,
    };
    this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment(player);
    this.players.set(socket, player);
    socket.send(JSON.stringify({
      type: "welcome", match: this.match, returns: this.returns, now: Date.now(), id: player.id, players: [...this.players.values()],
    } satisfies Update));
    this.broadcast({ type: "move", players: [player] }, socket);
    if (this.players.size === 2) this.restart();
    return response;
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const player = this.players.get(socket);
    const now = Date.now();
    if (!player || typeof message !== "string" || !/^!?[0-9a-f]$/.test(message)) return;
    const held = parseInt(message.slice(-1), 16);
    const input = this.inputs.get(player);
    if (!held) {
      // Even a tap shorter than one simulation tick should move the cursor.
      if (input?.pending) input.until = 0;
      else this.inputs.delete(player);
      return;
    }
    this.inputs.set(player, { held, until: now + 1000, pending: input?.pending ?? true,
      boost: message.startsWith("!") || !!input?.boost });
    if (!this.moving) {
      this.moving = true;
      setTimeout(() => this.step(), tick);
    }
  }

  private step() {
    const now = Date.now();
    const previous = new Map<Player, Point>();
    let collected = false;
    for (const [p, input] of this.inputs) {
      if (input.pending || now < input.until) {
        const from = { x: p.x, y: p.y };
        const live = this.match.phase !== "over";
        if (advance(p, input.held, now, live && input.boost)) {
          previous.set(p, from);
          if (live && collect(p, from, this.returns, now)) collected = true;
        }
        input.boost = false;
        input.pending = false;
      }
      if (now >= input.until) this.inputs.delete(p);
    }
    const plays = collisions(this.match, [...this.players.values()], previous, now);
    if (plays.length) {
      this.sync(plays);
      if (this.match.phase === "over") this.schedule();
    } else if (previous.size) {
      for (const [socket, p] of this.players) {
        if (previous.has(p)) socket.serializeAttachment(p);
      }
      this.broadcast({ type: "move", players: [...previous.keys()], returns: collected ? this.returns : undefined });
    }
    this.moving = this.inputs.size > 0;
    if (this.moving) setTimeout(() => this.step(), tick);
  }

  webSocketClose(socket: WebSocket) {
    const player = this.players.get(socket);
    if (!player) return;
    this.players.delete(socket);
    this.inputs.delete(player);
    this.broadcast({ type: "leave", id: player.id });
    const roster = [...this.players.values()];
    if (roster.length < 2) return this.restart();
    const team = smallerTeam(roster);
    const majority = roster.filter(p => p.team !== team);
    if (majority.length * 2 > roster.length + 1) {
      const moved = majority.at(-1)!;
      moved.team = team;
      moved.shield = Date.now() + shieldTime;
      this.sync();
    }
  }

  webSocketError(socket: WebSocket) {
    this.webSocketClose(socket);
  }

  private broadcast(update: Update, except?: WebSocket) {
    const data = JSON.stringify(update);
    for (const socket of this.players.keys()) {
      if (socket !== except && socket.readyState === WebSocket.OPEN) socket.send(data);
    }
  }
}
