import { DurableObject } from "cloudflare:workers";
import { capacity, roomPattern, tick, type Player, type Update } from "../protocol";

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
      id: String(this.nextId++),
      windows: new URL(request.url).searchParams.get("cursor") === "win",
      x: 0.1 + Math.random() * 0.8,
      y: 0.1 + Math.random() * 0.8,
    };
    this.ctx.acceptWebSocket(socket);
    socket.serializeAttachment(player);
    this.players.set(socket, player);
    socket.send(JSON.stringify({
      type: "welcome", id: player.id, players: [...this.players.values()],
    } satisfies Update));
    this.broadcast({ type: "move", players: [player] }, socket);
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
    if (!Array.isArray(point) || point.length !== 2 ||
        !point.every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return;
    [player.x, player.y] = point;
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
