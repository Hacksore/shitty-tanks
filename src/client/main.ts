import { avatar, explode, paintBoost, get, log, scoreboard, write } from "./arena";
import { cursorScale, impact, heading, capacity, cooldown, respawn, roomPattern, tick, type Match, type Player, keys, teams, type Update } from "../protocol";

const params = new URLSearchParams(location.search);
const room = params.get("room")?.toLowerCase() ?? "main";
const style = params.get("cursor");
const windows = style === "win" || (style !== "mac" && /^Win/i.test(navigator.platform));
const size = Math.min(5, Math.max(0.25, Number(params.get("size")) || cursorScale));
const root = document.documentElement;
const badge = document.querySelector("aside")!;
const status = document.querySelector("output")!;
badge.querySelector("span")!.textContent = "#" + room;

const players = new Map<string, ReturnType<typeof avatar>>();
let local: ReturnType<typeof avatar> | undefined;
let bot: typeof local;
let botOrigin = { x: .5, y: .5, time: 0 };
let socket: WebSocket | undefined;
let match: Match;
let offset = 0;
const time = () => Date.now() + offset;
let held = 0;
const movementKeys = new Set<keyof typeof keys>();
let active = 0;
let role = params.get("role");
const choices = document.querySelectorAll<HTMLButtonElement>("#roles button");
for (const choice of choices) {
  choice.onclick = () => {
    choice.blur();
    if (!local || socket?.readyState !== WebSocket.OPEN) return;
    release();
    role = choice.value;
    socket.send(role);
  };
}

function updateRoster() {
  if (!local) return;
  const counts = [0, 0];
  for (const { player } of players.values()) if (!player.spectating) counts[player.team]++;
  active = counts[0] + counts[1];
  const me = local.player;
  const selected = me.spectating ? "spectate" : teams[me.team].toLowerCase();
  root.classList.toggle("watching", !!me.spectating);
  for (const choice of choices) {
    choice.setAttribute("aria-pressed", String(choice.value === selected));
    const count = choice.value === "spectate" ? players.size - active : counts[Number(choice.dataset.team)];
    write(choice.querySelector("b")!, String(count));
  }
  status.value = `${players.size} / ${capacity}`;
  const practice = active === 1 && !me.spectating && match.phase === "practice";
  if (bot && (!practice || bot.player.team === me.team)) {
    bot.remove();
    bot = undefined;
    ready = 0;
    if (match.phase === "practice") match.score = [0, 0];
  }
  if (practice && !bot) {
    botOrigin = { x: .5, y: .5, time: time() };
    const names = ["Botato Prime", "Skibidi CPU", "Bot McBonk", "Lag Goblin", "Sir Beeps", "Clank Supreme"];
    const name = names[Math.floor(Math.random() * names.length)];
    bot = avatar({ id: "bot", name, windows: true, team: me.team === 0 ? 1 : 0, x: .5, y: .5 }, size);
  }
}
const boostKeys = new Set<string>();
let returns: number[] = [];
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
  movementKeys.clear();
  boostKeys.clear();
  ready = 0;
  root.classList.remove("connected");
  badge.classList.remove("live");
}

function updateRoom(update: Update) {
  let rosterChanged = update.type !== "move";
  if (update.type === "leave") {
    const departing = players.get(update.id);
    if (departing) {
      departing.remove();
      players.delete(update.id);
      log(departing.player.name + " left");
    }
  } else if (update.type === "full") {
    status.value = "Full · retrying…";
    return;
  } else {
    if (update.returns) returns = update.returns;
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
        rosterChanged = true;
        view = avatar(p, size, self);
        players.set(p.id, view);
        if (self || update.type !== "welcome") log(p.name + " joined");
      }
      if (!!view.player.spectating !== !!p.spectating || view.player.team !== p.team) {
        log(`${p.name} ${p.spectating ? "is spectating" : "joined " + teams[p.team]}`, p.spectating ? undefined : p.team);
      }
      const relocated = update.type === "match" && update.plays?.some(play => play.target === p.id);
      if (self) {
        local = view;

        if (!p.spectating && bot && match.phase === "practice" && ready <= time() &&
            (bot.player.shield ?? 0) <= time() && impact(view.player, p, bot.player) !== Infinity) {
          ready = time() + cooldown;
          match.score[p.team] += 2;
          explode(bot.player, p.team);
          respawn(bot.player, [p, bot.player], time());
          botOrigin = { x: bot.player.x, y: bot.player.y, time: time() };
          bot.move(bot.player, true);
          flash("+2 · Direct hit!");
        }
      }
      if (self && update.type === "move" && (view.player.refillAt ?? 0) > time() && !p.refillAt) {
        flash("Boost refilled!");
      }
      view.player = p;
      view.move(p, relocated);
    }
    if (update.type === "welcome") {
      retry = 500;
      badge.classList.add("live");
      root.classList.add("connected");
    }
    if (update.type === "match") {
      for (const { actor, target, hit } of update.plays ?? []) {
        const { team, name } = players.get(actor)!.player;
        explode(hit, team);
        log(`${name} hit ${players.get(target)!.player.name} · +2`, team);
        if (actor === local?.player.id) flash("+2 · Direct hit!");
        else if (target === local?.player.id) flash(`Hit by ${name} · Respawned`);
      }
    }
  }
  if (rosterChanged) updateRoster();
}
function connect() {
  const url = new URL("/socket", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("room", room);
  if (role) url.searchParams.set("role", role);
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

function sendKeys(boost = false) {
  if (socket?.readyState === WebSocket.OPEN && local && !local.player.spectating) {
    socket.send((boost ? "!" : "") + held.toString(16));
  }
}

function steer(event: KeyboardEvent) {
  if (!local || local.player.spectating || (event.code === "Space" && event.target instanceof HTMLButtonElement)) return;
  const down = event.type === "keydown";
  if (down && (event.ctrlKey || event.metaKey || event.altKey)) return;
  if (event.code === "Space" || event.code === "ShiftLeft" || event.code === "ShiftRight") {
    if (event.code === "Space") event.preventDefault();
    if (!down) boostKeys.delete(event.code);
    else if (!event.repeat) {
      boostKeys.add(event.code);
      if (held) sendKeys(true);
    }
    return;
  }
  if (event.repeat || !Object.hasOwn(keys, event.code)) return;
  const code = event.code as keyof typeof keys;
  if (down) movementKeys.add(code);
  else movementKeys.delete(code);
  let next = 0;
  for (const key of movementKeys) next |= keys[key];
  if (next === held) return;
  const boost = !held && boostKeys.size > 0;
  held = next;
  sendKeys(boost);
}

function release() {
  held = 0;
  movementKeys.clear();
  boostKeys.clear();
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
    const elapsed = now - botOrigin.time;
    const drift = Math.exp(-elapsed / 5000);
    const next = {
      x: .5 + (botOrigin.x - .5) * drift + .2 * Math.sin(elapsed / 3900),
      y: .5 + (botOrigin.y - .5) * drift + .14 * Math.sin(elapsed / 2600),
    };
    p.heading = heading(p, next);
    Object.assign(p, next);
    bot.move(p);
    bot.paint(now);
  }
  paintBoost(local.player, returns, now, match.phase === "over");
  scoreboard(match, local.player, now, bot ? ready : local.player.ready ?? 0, active);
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
