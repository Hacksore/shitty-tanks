import { randomName } from "./names";
import { DurableObject } from "cloudflare:workers";
import { advance, collect, collisions, contested, finish, smallerTeam, start } from "./game";
import { pickups, type Play, type Point, capacity, roomPattern, tick, type Player, type Update } from "../protocol";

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
        if (!player.name) {
          player.name = this.nextName();
          socket.serializeAttachment(player);
        }
        this.players.set(socket, player);
        // Resume numbering above active cursors after hibernation.
        if (Number.isSafeInteger(Number(player.id))) {
          this.nextId = Math.max(this.nextId, Number(player.id) + 1);
        }
      }
    }
    if (contested(this.roster())) this.restart();
  }

  private nextName() {
    return randomName(new Set(Array.from(this.players.values(), p => p.name)));
  }

  private roster() {
    return [...this.players.values()].filter(p => !p.spectating);
  }

  private reconcile(changedRole = false) {
    const playing = contested(this.roster());
    if (playing !== (this.match.phase !== "practice")) this.restart();
    else if (changedRole) this.sync();
  }

  private restart() {
    const roster = this.roster();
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
      finish(this.match, this.roster(), Date.now());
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

    const params = new URL(request.url).searchParams;
    const role = params.get("role");
    const player: Player = {
      team: role === "volt" ? 0 : role === "ember" ? 1 : smallerTeam(this.roster()),
      spectating: role === "spectate",
      id: String(this.nextId++),
      name: this.nextName(),
      windows: params.get("cursor") === "win",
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
    this.reconcile();
    return response;
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const player = this.players.get(socket);
    const now = Date.now();
    if (!player || typeof message !== "string") return;
    if (message === "volt" || message === "ember" || message === "spectate") {
      const watching = message === "spectate";
      const team = watching ? player.team : message === "volt" ? 0 : 1;
      if (!!player.spectating === watching && player.team === team) return;
      this.inputs.delete(player);
      player.spectating = watching;
      player.team = team;
      delete player.burstUntil;
      this.reconcile(true);
      return;
    }
    if (player.spectating || !/^!?[0-9a-f]$/.test(message)) return;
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
    const plays = collisions(this.match, this.roster(), previous, now);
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
    this.reconcile();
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
