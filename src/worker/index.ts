import { teamView } from "./vision";
export { PromptInbox } from "./inbox";
import { randomName } from "./names";
import { DurableObject } from "cloudflare:workers";
import { respawn, openLane, nextGate, generateMap, statsFor, PowerUps, advance, collect, simulate, fire, reload, advanceBot, smallerTeam, start } from "./game";
import { botModes, type BotMode, arenaWidth, arenaHeight, tankRadius, spawnInset, spawnRows, maps, canFire, magazineSize, maxHp, type Missile, boosting, teamSize, type Team, pickups, type Play, type Point, capacity, roomPattern, tick, type Player, type Update } from "../protocol";

export default {
  fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return new Response(null, { status: 403 });
    if (url.pathname === "/prompts") {
      return ctx.exports.PromptInbox.getByName("game").fetch(request);
    }
    const room = url.searchParams.get("room") ?? "";
    if (url.pathname === "/__room-admin") {
      const key = (env as Env & { LOCAL_ROOM_KEY?: string }).LOCAL_ROOM_KEY;
      if (!key || request.headers.get("x-room-key") !== key || request.method !== "POST" ||
          origin !== url.origin || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
        return new Response(null, { status: 403 });
      }
      if (!roomPattern.test(room)) return new Response(null, { status: 400 });
      return ctx.exports.Room.getByName(room).fetch(request);
    }
    if (url.pathname !== "/socket" || !roomPattern.test(room)) {
      return new Response("Unknown room", { status: 404 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket required", { status: 426 });
    }
    return ctx.exports.Room.getByName(room).fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class Room extends DurableObject {
  private players = new Map<WebSocket, Player>();
  private inputs = new Map<Player, { held: number; until: number; pending: boolean; boost: boolean }>();
  private missiles: Missile[] = [];
  private shots = new Map<Player, number>();
  private nextMissile = 1;
  private packs = new PowerUps();
  private returns = pickups.map(() => 0);
  private bots = new Set<Player>();
  private nextBot = 1;
  private loop?: ReturnType<typeof setTimeout>;
  private match = start([], 0);
  private timer?: ReturnType<typeof setTimeout>;
  private nextId = 1;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    for (const socket of ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const player: Player = socket.deserializeAttachment();
      if (!player.name) player.name = this.nextName();
      if (this.roster().filter(p => p.team === player.team).length >= teamSize) player.spectating = true;
      this.players.set(socket, player);
      if (Number.isSafeInteger(Number(player.id))) this.nextId = Math.max(this.nextId, Number(player.id) + 1);
    }
    if (this.players.size) this.restart();
  }

  private all() {
    return [...this.players.values(), ...this.bots];
  }

  private nextName() {
    return randomName(new Set(this.all().map(p => p.name.toLowerCase())));
  }

  private roster() {
    return this.all().filter(p => !p.spectating);
  }

  private replaceWithBot(p: Player) {
    this.bots.add({ ...p, bot: true, id: "b" + this.nextBot++, name: this.nextName() });
  }

  private openSlot(team: Team): Player | undefined {
    if (!this.match.botsEnabled) {
      const roster = this.roster();
      if (roster.filter(p => p.team === team).length >= teamSize) return;
      const heading = team ? Math.PI : 0;
      // Both teams can occupy the base. Keep a second row behind the normal spawns.
      for (const inset of [spawnInset, tankRadius]) {
        const x = (team ? arenaWidth - inset : inset) / arenaWidth;
        for (const y of spawnRows) {
          if (roster.some(p => !p.dead && Math.hypot((p.x - x) * arenaWidth, (p.y - y) * arenaHeight) < 2 * tankRadius)) continue;
          return { team, id: "", name: "", x, y, heading, aim: heading, hp: maxHp, ammo: magazineSize };
        }
      }
      return;
    }
    const available = [...this.bots].filter(p => p.team === team);
    return available.find(p => !p.dead) ?? available[0];
  }

  private takeSlot(player: Player, slot: Player): Player {
    this.bots.delete(slot);
    return { ...slot, id: player.id, name: player.name, bot: false, spectating: false };
  }

  private restart(notify = true, index = this.match.phase === "over" ? (this.match.map.index + 1) % maps.length : 0) {
    this.inputs.clear();
    this.shots.clear();
    this.missiles.length = 0;
    this.returns.fill(0);
    const botsEnabled = !notify || this.match.botsEnabled;
    if (!botsEnabled) this.bots.clear();
    for (const team of [0, 1] as const) {
      const side = this.roster().filter(p => p.team === team);
      for (let i = side.length; botsEnabled && i < teamSize; i++) {
        this.replaceWithBot({ team, id: "", name: "", hp: maxHp, ammo: magazineSize, x: 0, y: 0 });
      }
      this.roster().filter(p => p.team === team).forEach((p, index) => {
        p.x = (team ? arenaWidth - spawnInset : spawnInset) / arenaWidth;
        p.y = spawnRows[index];
        p.heading = team ? Math.PI : 0;
      });
    }
    const map = generateMap(index);
    const modes = this.match.botModes;
    this.match = start(this.roster(), Date.now(), map);
    this.match.botsEnabled = botsEnabled;
    if (notify) this.match.botModes = modes;
    this.packs = new PowerUps();
    this.packs.spawn(this.roster(), Date.now(), map);
    if (notify) this.sync(undefined, true);
    this.schedule();
    this.wake();
  }

  private wake() {
    if (this.loop === undefined && this.match.phase === "live" && (this.packs.waiting || this.shots.size || this.missiles.length || this.bots.size || this.inputs.size || this.roster().some(p => p.dead || boosting(p, Date.now())))) {
      this.loop = setTimeout(() => this.step(), tick);
    }
  }

  private schedule() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    if (this.match.restartAt !== undefined) {
      this.timer = setTimeout(() => this.restart(), Math.max(0, this.match.restartAt - Date.now()));
      return;
    }
    const lane = nextGate(this.match.map);
    // Keep the clock synced in idle human-only rooms after the gates open.
    // Hibernating with players connected would reset the in-memory battlefield.
    const delay = lane ? this.match.startedAt + lane.opensAt - Date.now() : 60_000;
    this.timer = setTimeout(() => {
      if (lane) openLane(this.match.map, lane.y);
      this.sync();
      this.schedule();
    }, Math.max(0, delay));
  }

  private administer(params: URLSearchParams) {
    const status = (code: number) => new Response(null, { status: code });
    if (!this.players.size) return status(409);
    const action = params.get("action");
    if (action === "fill") {
      const enabled = params.get("enabled");
      if (enabled !== "true" && enabled !== "false") return status(400);
      if (this.match.botsEnabled !== (enabled === "true")) {
        this.match.botsEnabled = enabled === "true";
        this.restart(true, this.match.map.index);
      }
    } else if (action === "bots") {
      const team = params.get("team");
      const mode = params.get("mode");
      if ((team !== "0" && team !== "1") || !botModes.some(m => m === mode)) return status(400);
      this.match.botModes[Number(team)] = mode as BotMode;
      this.sync();
      this.wake();
    } else if (action === "reset") {
      const map = params.get("map");
      const index = maps.findIndex((_, i) => String(i) === map);
      if (index < 0) return status(400);
      this.restart(true, index);
    } else return status(400);
    return status(204);
  }

  private sync(plays?: Play[], restarted?: boolean) {
    if (!this.match.botsEnabled && this.match.phase === "live") {
      this.match.alive = [0, 0];
      for (const p of this.roster()) if (!p.dead) this.match.alive[p.team]++;
    }
    for (const [socket, p] of this.players) socket.serializeAttachment(p);
    this.broadcast({ type: "match", restarted, match: this.match, missiles: this.missiles, packs: this.packs.active, returns: this.returns, now: Date.now(),
      players: this.all(), plays });
  }

  fetch(request: Request) {
    if (request.method === "POST" && new URL(request.url).pathname === "/__room-admin") {
      return this.administer(new URL(request.url).searchParams);
    }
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
    const team = role === "volt" ? 0 : role === "ember" ? 1 : smallerTeam(this.roster().filter(p => !p.bot));
    let player: Player = {
      team, spectating: role === "spectate",
      id: String(this.nextId++), name: this.nextName(),
      hp: maxHp, ammo: magazineSize, x: .5, y: .5,
    };
    const first = this.players.size === 0;
    if (!first && !player.spectating) {
      let slot = this.openSlot(team);
      if (slot?.dead && role !== "volt" && role !== "ember") {
        slot = [...this.bots].find(p => !p.dead) ?? slot;
      }
      if (slot) player = this.takeSlot(player, slot);
      else player.spectating = true;
    }
    this.ctx.acceptWebSocket(socket);
    this.players.set(socket, player);
    if (first) this.restart(false);
    else if (!this.match.botsEnabled && !player.spectating && this.match.phase === "live") this.match.alive[team]++;
    socket.serializeAttachment(player);
    socket.send(JSON.stringify(teamView({
      type: "welcome", match: this.match, missiles: this.missiles, packs: this.packs.active, returns: this.returns, now: Date.now(), id: player.id, players: this.all(),
    }, player.spectating ? undefined : player.team, this.match, this.roster())));
    if (!first) {
      if (player.spectating) this.broadcast({ type: "move", now: Date.now(), players: [player] }, socket);
      else this.sync();
    }
    return response;
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const player = this.players.get(socket);
    const now = Date.now();
    if (!player || typeof message !== "string") return;
    if (message.length > 128) return;
    if (message.startsWith("name:")) {
      const name = message.slice(5).trim().replace(/ +/g, " ");
      const reason = !/^[\p{L}\p{N}_ -]{1,20}$/u.test(name)
        ? "Use 1–20 letters, numbers, spaces, - or _"
        : this.all().some(p => p !== player && p.name.toLowerCase() === name.toLowerCase())
          ? "That name is already taken" : "";
      if (reason) {
        socket.send(JSON.stringify({ type: "nameError", reason } satisfies Update));
        return;
      }
      player.name = name;
      socket.serializeAttachment(player);
      for (const m of this.missiles) if (m.actor === player.id) m.name = name;
      this.broadcast({ type: "move", now, players: [player] });
      return;
    }
    if (message === "volt" || message === "ember" || message === "spectate") {
      const watching = message === "spectate";
      const team = watching ? player.team : message === "volt" ? 0 : 1;
      if (!!player.spectating === watching && player.team === team) return;
      if (!player.spectating && player.dead && this.match.phase === "live") {
        socket.send(JSON.stringify({ type: "denied", reason: "Wait until you respawn" } satisfies Update));
        return;
      }
      const slot = watching ? undefined : this.openSlot(team);
      if (!watching && !slot) {
        // A spectator has no seat to offer. Active players trade tanks in place.
        const partner = !player.spectating && [...this.players.entries()]
          .filter(([, p]) => !p.spectating && p.team === team && !p.dead)
          .sort(([, a], [, b]) => Math.abs(a.y - player.y) - Math.abs(b.y - player.y))[0];
        if (!partner) {
          socket.send(JSON.stringify({ type: "denied", reason: player.spectating ?
            "Team full" : "Team respawning" } satisfies Update));
          return;
        }
        const [otherSocket, other] = partner;
        this.shots.delete(other);
        this.inputs.delete(other);
        this.players.set(otherSocket, this.takeSlot(other, player));
        this.players.set(socket, this.takeSlot(player, other));
      } else {
        if (!player.spectating && this.match.botsEnabled) this.replaceWithBot(player);
        this.players.set(socket, slot ? this.takeSlot(player, slot) : { ...player, spectating: true });
      }
      this.shots.delete(player);
      this.inputs.delete(player);
      this.sync();
      this.wake();
      return;
    }
    if (player.spectating || player.dead || this.match.phase !== "live") return;
    if (message === "reload") {
      if (reload(player, now)) {
        this.shots.delete(player);
        socket.serializeAttachment(player);
        this.broadcast({ type: "move", now, players: [player] });
      }
      return;
    }
    if (message.startsWith("fire:")) {
      const angle = Number(message.slice(5));
      if (message.length > 5 && Math.abs(angle) <= Math.PI && canFire(player, now)) {
        this.shots.set(player, angle);
        this.wake();
      }
      return;
    }
    if (!/^!?[0-9a-f]$/.test(message)) return;
    const held = parseInt(message.slice(-1), 16);
    const input = this.inputs.get(player);
    if (!held) {
      // Even a tap shorter than one simulation tick should move the tank.
      if (input?.pending) input.until = 0;
      else this.inputs.delete(player);
      return;
    }
    this.inputs.set(player, { held, until: now + 1000, pending: message.startsWith("!") || (input?.pending ?? true),
      boost: message.startsWith("!") || !!input?.boost });
    this.wake();
  }

  private step() {
    this.loop = undefined;
    if (this.match.phase === "over" || !this.players.size) return;
    const now = Date.now();
    const roster = this.roster();
    const revived = respawn(this.match, roster, now);
    // Humans precede bots in the roster. Shuffle only the bot suffix so neither
    // squad always gets to aim after the other squad has moved into range.
    const firstBot = roster.length - this.bots.size;
    for (let i = roster.length - 1; i > firstBot; i--) {
      const j = firstBot + Math.floor(Math.random() * (i - firstBot + 1));
      [roster[i], roster[j]] = [roster[j], roster[i]];
    }
    const previous = new Map<Player, Point>();
    let collected = false;
    let packsChanged = this.packs.waiting && this.packs.spawn(roster, now, this.match.map);
    for (const p of roster) {
      if (p.dead) continue;
      const from = { x: p.x, y: p.y };
      let moved;
      if (p.bot) {
        if (this.match.botModes[p.team] === "frozen" || now < this.match.startedAt + 1800) continue;
        moved = advanceBot(p, roster, now, this.match.map, this.match.startedAt);
      } else {
        const input = this.inputs.get(p);
        if (input && now >= input.until) this.inputs.delete(p);
        if (input && (input.pending || now < input.until)) {
          moved = advance(p, input.held, now, input.boost, this.match.map, roster);
          input.pending = input.boost = false;
        } else if (boosting(p, now)) {
          moved = advance(p, 0, now, false, this.match.map, roster);
        }
      }
      const aim = this.shots.get(p);
      if (aim !== undefined) p.aim = aim;
      if (p.bot ? this.match.botModes[p.team] === "active" : aim !== undefined) {
        const missile = (!p.bot || p.aim !== undefined) && fire(p, this.nextMissile, now);
        if (missile) {
          this.nextMissile++;
          this.missiles.push(missile);
          statsFor(this.match, p.id).shots++;
          moved = true;
        }
      }
      if (this.packs.collect(p, from, now)) {
        packsChanged = true;
        moved = true;
      }
      if (moved) {
        previous.set(p, from);
        if (collect(p, from, this.returns, now)) collected = true;
      }
    }
    this.shots.clear();
    const flying = this.missiles.length > 0;
    const plays = simulate(this.match, roster, previous, this.missiles, now);
    if (plays.length || revived) {
      for (const p of roster) {
        if (!p.dead || p.bot) continue;
        this.inputs.delete(p);
      }
      this.sync(plays);
      this.schedule();
    } else if (previous.size || flying || packsChanged) {
      for (const [socket, p] of this.players) {
        if (previous.has(p)) socket.serializeAttachment(p);
      }
      this.broadcast({ type: "move", now, missiles: this.missiles, players: [...previous.keys()],
        packs: packsChanged ? this.packs.active : undefined, returns: collected ? this.returns : undefined });
    }
    this.wake();
  }

  webSocketClose(socket: WebSocket) {
    const player = this.players.get(socket);
    if (!player) return;
    this.players.delete(socket);
    this.shots.delete(player);
    this.inputs.delete(player);
    if (!this.players.size) {
      clearTimeout(this.timer ?? null);
      clearTimeout(this.loop ?? null);
      this.timer = this.loop = undefined;
      this.bots.clear();
      return;
    }
    if (!player.spectating && this.match.botsEnabled) this.replaceWithBot(player);
    this.broadcast({ type: "leave", id: player.id });
    if (!player.spectating) this.sync();
    this.wake();
  }

  webSocketError(socket: WebSocket) {
    this.webSocketClose(socket);
  }

  private broadcast(update: Update, except?: WebSocket) {
    const roster = this.roster();
    const packets = new Map<Team | undefined, string>();
    for (const [socket, player] of this.players) {
      if (socket === except || socket.readyState !== WebSocket.OPEN) continue;
      const team = player.spectating ? undefined : player.team;
      let packet = packets.get(team);
      if (!packet) {
        packet = JSON.stringify(teamView(update, team, this.match, roster));
        packets.set(team, packet);
      }
      socket.send(packet);
    }
  }
}
