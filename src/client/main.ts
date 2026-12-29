import { avatar, get, log, scoreboard, write } from "./arena";
import { box, capacity, cooldown, jailTime, roomPattern, tick, type Match, type Player, type Point, type Update } from "../protocol";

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
let position: Point | undefined;
let anchor: Point | undefined;
let ready = 0;
let retry = 500;
let timer: number | undefined;
let dirty = false;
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
  bot = local = anchor = undefined;
  ready = 0;
  root.classList.remove("active", "compare", "connected");
  badge.classList.remove("live");
}

function updateRoom(update: Update) {
  if (update.type === "leave") {
    players.get(update.id)?.remove();
    if (players.delete(update.id)) log("Cursor #" + update.id + " left", "left");
  } else if (update.type === "full") {
    status.value = "Full · retrying…";
    return;
  } else {
    if (update.type !== "move") {
      offset = update.now - Date.now();
      if (update.type === "welcome" || match.phase !== update.match.phase) {
        anchor = undefined;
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
        if (self || update.type !== "welcome") log("Cursor #" + p.id + " joined", "joined");
      }
      if (self && (view.player.team !== p.team || (p.jailed ?? 0) > time())) anchor = undefined;
      view.player = p;
      if (self) {
        local = view;
        position ??= { x: p.x, y: p.y };
        if ((p.jailed ?? 0) > time()) {
          position = { x: p.x, y: p.y };
          dirty = false;
          compare(false);
        }
        view.move(position, !!p.jailed && p.jailed > time());
      } else view.move(p);
    }
    if (update.type === "welcome") {
      retry = 500;
      badge.classList.add("live");
      root.classList.add("connected");
      dirty = true;
    }
    if (match.phase === "practice" && local && !bot) {
      bot = avatar({ id: "bot", windows: true, team: local.player.team === 0 ? 1 : 0, x: .6, y: .5 }, size);
    } else if (match.phase !== "practice") {
      bot?.remove();
      bot = undefined;
    }
    if (update.type === "match" && update.play) {
      const { actor, caught, saved } = update.play;
      const color = players.get(actor)?.player.team ? "left" : "joined";
      if (caught.length) log(`#${actor} jailed #${caught.join(", #")}`, color);
      if (saved.length) log(`#${actor} freed #${saved.join(", #")}`, color);
      if (actor === local?.player.id) flash(`+${caught.length * 2 + saved.length} · ${caught.length > 1 ? "Multi-catch!" : saved.length ? "Jailbreak!" : "Caught!"}`);
      else if (caught.includes(local!.player.id)) flash("Boxed by #" + actor);
      else if (saved.includes(local!.player.id)) flash("Freed by #" + actor);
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

function compare(enabled: boolean) {
  root.classList.toggle("compare", enabled);
  local?.cursor.compare(enabled);
}

function send(action?: string) {
  if (!position || socket?.readyState !== WebSocket.OPEN) return;
  const { x, y } = position;
  socket.send(JSON.stringify(action ? [x, y, action] : [x, y]));
  dirty = false;
}

function track(event: PointerEvent) {
  if (!event.isPrimary || !local || (local.player.jailed ?? 0) > time()) return;
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  position = { x: clamp(event.clientX / innerWidth), y: clamp(event.clientY / innerHeight) };
  local.move(position, !root.classList.contains("active"));
  root.classList.add("active");
  if (anchor) local.paint(time(), position, anchor);
  compare(event.shiftKey);
  dirty = true;
}

window.addEventListener("pointermove", track);
window.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || !local || event.target === get("invite")) return;
  track(event);
  if ((local.player.jailed ?? 0) > time() || match.phase === "over" || ready > time()) return;
  root.setPointerCapture(event.pointerId);
  anchor = position;
  if (!bot) send("start");
});

window.addEventListener("pointerup", event => {
  if (!anchor || !event.isPrimary || !local || !position) return;
  track(event);
  const area = box(anchor, position);
  anchor = undefined;
  local.paint(time(), position);
  if (!bot) send("end");
  if (!area.valid) return flash("Too big · Try a smaller box");
  if (!area.width || !area.height) return;
  const now = time();
  ready = now + cooldown;
  if (bot && area.contains(bot.player) && (bot.player.jailed ?? 0) <= now) {
    bot.player.jailed = now + jailTime;
    match.score[local.player.team] += 2;
    flash("+2 · Bot jailed!");
  }
});

function paint() {
  if (!local || !position) return;
  const now = time();
  for (const view of players.values()) {
    if (view === local) view.paint(now, position, anchor);
    else view.paint(now, view.player, view.player.anchor);
  }
  if (bot) {
    const p = bot.player;
    if ((p.jailed ?? 0) <= now) {
      p.x = .5 + .24 * Math.sin(now / 2400);
      p.y = .5 + .17 * Math.sin(now / 1500);
      bot.move(p);
    }
    bot.paint(now, p);
  }
  scoreboard(match, local.player, now, ready, !!anchor);
}

window.setInterval(() => {
  paint();
  if (dirty && local && !socket?.bufferedAmount) send();
}, tick);

function release() {
  if (anchor) send("cancel");
  anchor = undefined;
  root.classList.remove("active");
  compare(false);
}
window.addEventListener("pointercancel", release);
root.addEventListener("pointerleave", () => { if (!anchor) release(); });
window.addEventListener("blur", release);
window.addEventListener("keydown", event => {
  if (event.key === "Escape") release();
  if (event.key === "Shift" && (local?.player.jailed ?? 0) <= time()) compare(true);
});
window.addEventListener("keyup", event => {
  if (event.key === "Shift") compare(false);
});
window.addEventListener("resize", () => {
  for (const view of players.values()) view.move(view === local ? position! : view.player, true);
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
