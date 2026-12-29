import { DurableObject } from "cloudflare:workers";
import { capture, finish, smallerTeam, start } from "./game";
import { type Play, capacity, roomPattern, tick, type Player, type Update } from "../protocol";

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
  private pending = new Map<string, Player>();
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

  private sync(play?: Play) {
    for (const [socket, p] of this.players) socket.serializeAttachment(p);
    this.broadcast({ type: "match", match: this.match, now: Date.now(),
      players: [...this.players.values()], play });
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
      type: "welcome", match: this.match, now: Date.now(), id: player.id, players: [...this.players.values()],
    } satisfies Update));
    this.broadcast({ type: "move", players: [player] }, socket);
    if (this.players.size === 2) this.restart();
    return response;
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const player = this.players.get(socket);
    if (!player || typeof message !== "string" || message.length > 128) return;
    let point: unknown;
    try {
      point = JSON.parse(message);
    } catch {
      return;
    }
    if (!Array.isArray(point) || point.length < 2 || point.length > 3 ||
        !point.slice(0, 2).every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return;
    const [x, y, action] = point;
    const now = Date.now();
    if ((player.jailed ?? 0) > now) return;
    player.x = x;
    player.y = y;
    if (action === "start" && this.match.phase === "live" && !player.anchor &&
        (player.ready ?? 0) <= now) {
      player.anchor = { x, y };
    } else if (action === "cancel") {
      delete player.anchor;
    } else if (action === "end" && player.anchor) {
      const play = capture(this.match, [...this.players.values()], player, now);
      if (play && (play.caught.length || play.saved.length)) {
        this.sync(play);
        if (this.match.phase === "over") this.schedule();
        return;
      }
    }
    socket.serializeAttachment(player);

    // Send at most one batch per tick, regardless of how many players move.
    if (this.pending.size === 0) {
      setTimeout(() => {
        if (this.pending.size) this.broadcast({ type: "move", players: [...this.pending.values()] });
        this.pending.clear();
      }, tick);
    }
    this.pending.set(player.id, player);
  }

  webSocketClose(socket: WebSocket) {
    const player = this.players.get(socket);
    if (!player) return;
    this.players.delete(socket);
    this.pending.delete(player.id);
    this.broadcast({ type: "leave", id: player.id });
    const roster = [...this.players.values()];
    if (roster.length < 2) return this.restart();
    const team = smallerTeam(roster);
    const majority = roster.filter(p => p.team !== team);
    if (majority.length * 2 > roster.length + 1) {
      const moved = majority.at(-1)!;
      moved.team = team;
      delete moved.anchor;
      delete moved.jailed;
      moved.shield = Date.now() + 3000;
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
