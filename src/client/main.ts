import { avatar, explode, get, log, scoreboard, write } from "./arena";
import { impact, heading, capacity, cooldown, jailTime, roomPattern, tick, type Match, type Player, keys, type Update } from "../protocol";

const params = new URLSearchParams(location.search);
const room = params.get("room")?.toLowerCase() ?? "main";
const style = params.get("cursor");
const windows = style === "win" || (style !== "mac" && /^Win/i.test(navigator.platform));
const size = Math.min(5, Math.max(0.25, Number(params.get("size")) || 1));
const root = document.documentElement;
const badge = document.querySelector("aside")!;
const status = document.querySelector("output")!;
badge.querySelector("span")!.textContent = "#" + room;

const players = new Map<string, ReturnType<typeof avatar>>();
let local: ReturnType<typeof avatar> | undefined;
let bot: typeof local;
let socket: WebSocket | undefined;
let match: Match;
let offset = 0;
const time = () => Date.now() + offset;
let held = 0;
let ready = 0;
let retry = 500;
let timer: number | undefined;

let notice: number | undefined;

function flash(message: string) {
  clearTimeout(notice);
  write(get("notice"), message);
  notice = window.setTimeout(() => write(get("notice"), ""), 1500);
}

function reset() {
  for (const p of players.values()) p.remove();
  players.clear();
  bot?.remove();
  bot = local = undefined;
  held = 0;
  ready = 0;
  root.classList.remove("connected");
  badge.classList.remove("live");
}

function updateRoom(update: Update) {
  if (update.type === "leave") {
    players.get(update.id)?.remove();
    if (players.delete(update.id)) log("Cursor #" + update.id + " left");
  } else if (update.type === "full") {
    status.value = "Full · retrying…";
    return;
  } else {
    if (update.type !== "move") {
      offset = update.now - Date.now();
      if (update.type === "welcome" || match.phase !== update.match.phase) {
        ready = 0;
        if (update.match.phase === "live") flash("Round live · Go!");
      }
      match = update.match;
    }
    for (const p of update.players) {
      const self = update.type === "welcome" ? p.id === update.id : p.id === local?.player.id;
      let view = players.get(p.id);
      if (!view) {
        view = avatar(p, size, self);
        players.set(p.id, view);
        if (self || update.type !== "welcome") log("Cursor #" + p.id + " joined");
      }
      const jailed = (p.jailed ?? 0) > time();
      if (self) {
        local = view;

        if (bot && match.phase === "practice" && ready <= time() &&
            (bot.player.shield ?? 0) <= time() && impact(view.player, p, bot.player) !== Infinity) {
          ready = time() + cooldown;
          bot.player.jailed = time() + jailTime;
          bot.player.shield = bot.player.jailed + 3000;
          match.score[p.team] += 2;
          explode(bot.player, p.team);
          flash("+2 · Bot jailed!");
        }
      }
      view.player = p;
      view.move(p, jailed);
    }
    if (update.type === "welcome") {
      retry = 500;
      badge.classList.add("live");
      root.classList.add("connected");
    }
    if (match.phase === "practice" && local && !bot) {
      bot = avatar({ id: "bot", windows: true, team: local.player.team === 0 ? 1 : 0, x: .6, y: .5 }, size);
    } else if (match.phase !== "practice") {
      bot?.remove();
      bot = undefined;
    }
    if (update.type === "match") {
      for (const { actor, caught, saved } of update.plays ?? []) {
        const team = players.get(actor)!.player.team;
        const target = caught[0] ?? saved[0];
        explode(players.get(target)!.player, team, !!saved.length);
        log(`#${actor} ${caught.length ? "jailed" : "freed"} #${target}`, team);
        if (actor === local?.player.id) flash(caught.length ? "+2 · Direct hit!" : "+1 · Jailbreak!");
        else if (target === local?.player.id) flash((caught.length ? "Hit by #" : "Freed by #") + actor);
      }
    }
  }
  status.value = `${players.size} / ${capacity}`;
}
function connect() {
  const url = new URL("/socket", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("room", room);
  url.searchParams.set("cursor", windows ? "win" : "mac");
  const ws = new WebSocket(url);
  socket = ws;
  let full = false;
  ws.onmessage = event => {
    if (socket !== ws) return;
    const update: Update = JSON.parse(event.data);
    full = update.type === "full";
    updateRoom(update);
  };
  ws.onclose = event => {
    if (socket !== ws) return;
    reset();
    full ||= event.code === 4001;
    status.value = full ? `Full · ${capacity} / ${capacity} · retrying…` : "Reconnecting…";
    timer = window.setTimeout(connect, (full ? 5000 : retry) + Math.random() * 500);
    retry = Math.min(retry * 2, 10000);
  };
}

function sendKeys() {
  if (socket?.readyState === WebSocket.OPEN && local) socket.send(held.toString(16));
}

function steer(event: KeyboardEvent) {
  if (!Object.hasOwn(keys, event.code)) return;
  const down = event.type === "keydown";
  if (down && (event.ctrlKey || event.metaKey || event.altKey || event.repeat)) return;
  const bit = keys[event.code as keyof typeof keys];
  const next = down ? held | bit : held & ~bit;
  if (next === held) return;
  held = next;
  sendKeys();
}

function release() {
  held = 0;
  sendKeys();
}

window.addEventListener("keydown", steer);
window.addEventListener("keyup", steer);
window.addEventListener("blur", release);
document.addEventListener("visibilitychange", () => { if (document.hidden) release(); });
// Refresh held input so a lost connection cannot leave a cursor moving indefinitely.
window.setInterval(() => { if (held) sendKeys(); }, 250);
window.setInterval(() => {
  if (!local) return;
  const now = time();
  for (const view of players.values()) view.paint(now);
  if (bot) {
    const p = bot.player;
    if ((p.jailed ?? 0) <= now) {
      const next = { x: .5 + .2 * Math.sin(now / 3900), y: .5 + .14 * Math.sin(now / 2600) };
      p.heading = heading(p, next);
      Object.assign(p, next);
      bot.move(p);
    }
    bot.paint(now);
  }
  scoreboard(match, local.player, now, bot ? ready : local.player.ready ?? 0);
}, tick);

window.addEventListener("resize", () => {
  for (const view of players.values()) view.move(view.player, true);
  if (bot) bot.move(bot.player, true);
});
get("invite").onclick = async () => {
  const link = new URL(location.pathname, location.origin);
  link.searchParams.set("room", room);
  try {
    await navigator.clipboard.writeText(link.href);
    flash("Room link copied");
  } catch {
    window.prompt("Copy room link", link.href);
  }
};
window.addEventListener("pagehide", () => {
  clearTimeout(timer);
  socket?.close();
  socket = undefined;
  reset();
});
window.addEventListener("pageshow", () => {
  if (roomPattern.test(room)) connect();
  else status.value = "Invalid room";
});
