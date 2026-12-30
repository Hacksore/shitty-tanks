import { unproject, worldKeys } from "./projection";
import type { Effect } from "./sound";
import { drawScene, follow, announceDeath, leaderboard, avatar, renderPacks, renderMissiles, renderMap, impactEffect, paintHotbar, get, log, scoreboard, write } from "./arena";
import { nexusWinner, maps, gateLanes, botModes, type Draft, type PromptLog, type Snapshot, canFire, heading, type Point, capacity, teamSize, roomPattern, tick, type Match, type Player, keys, teams, type Update } from "../protocol";

// Audio is optional. Start networking even if the sound module fails to load.
const soundButton = document.querySelector<HTMLButtonElement>("#sound")!;
let play: (effect: Effect, volume?: number, delay?: number) => void = () => {};
let audio: ReturnType<typeof import("./sound").setupSound> | undefined;
soundButton.disabled = true;
void import("./sound").then(({ setupSound }) => {
  audio = setupSound(soundButton);
  play = audio.play;
  soundButton.disabled = false;
}).catch(error => {
  soundButton.textContent = "No audio";
  console.warn("Game sound unavailable", error);
});

const params = new URLSearchParams(location.search);
const room = params.get("room")?.toLowerCase() ?? "main";
const root = document.documentElement;
const badge = document.querySelector("aside")!;
const status = document.querySelector("output")!;
badge.querySelector("span")!.textContent = "#" + room;

const players = new Map<string, ReturnType<typeof avatar>>();
let local: ReturnType<typeof avatar> | undefined;
let socket: WebSocket | undefined;
let match: Match;
let offset = 0;
const time = () => Date.now() + offset;
let held = 0;
const movementKeys = new Set<keyof typeof keys>();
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

const ownerPage = import.meta.env.DEV && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const admin = get("admin");
const botFill = admin.querySelector<HTMLSelectElement>("#botFill")!;
const botSelectors = admin.querySelectorAll<HTMLSelectElement>("[data-team] select");
const mapSelector = admin.querySelector<HTMLSelectElement>("#adminMap")!;
function syncAdmin(newRound: boolean) {
  if (!ownerPage) return;
  botFill.value = String(match.botsEnabled);
  botSelectors.forEach((selector, i) => {
    selector.value = match.botModes[i];
    selector.disabled = !match.botsEnabled;
  });
  if (newRound) mapSelector.value = String(match.map.index);
}

if (ownerPage) {
  get("adminButton").hidden = false;
  write(get("adminRoom"), "#" + room + " · Local controls");
  maps.forEach(({ name }, i) => mapSelector.add(new Option(name, String(i))));
  const feedback = get("adminStatus");
  admin.addEventListener("toggle", () => {
    if (admin.matches(":popover-open")) {
      release();
      syncAdmin(true);
      write(feedback, "");
      botFill.focus();
    }
  });
  admin.addEventListener("keydown", e => e.stopPropagation());
  admin.addEventListener("keyup", e => e.stopPropagation());
  const controls = admin.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("select, .actions button");
  async function command(action: string, options: Record<string, string> = {}) {
    const query = new URLSearchParams({ room, action, ...options });
    controls.forEach(node => node.disabled = true);
    write(feedback, "Applying…");
    try {
      const response = await fetch("/__room-admin?" + query, {
        method: "POST", headers: { "X-Game-Master": "1" }, redirect: "error", signal: AbortSignal.timeout(5000),
      });
      write(feedback, response.status === 204 ? "Applied to #" + room :
        response.status === 403 ? "Local access required" : "Room unavailable");
    } catch {
      write(feedback, "Could not reach the room");
    } finally {
      controls.forEach(node => node.disabled = false);
      syncAdmin(false);
    }
  }
  botFill.onchange = () => void command("fill", { enabled: botFill.value });
  const labels = { active: "Move and fire", passive: "Move only", frozen: "Frozen" };
  botSelectors.forEach((selector, i) => {
    for (const mode of botModes) selector.add(new Option(labels[mode], mode));
    selector.onchange = () => void command("bots", { team: String(i), mode: selector.value });
  });
  get("resetRound").onclick = () => void command("reset", { map: mapSelector.value });
} else {
  get("adminButton").remove();
  admin.remove();
}

const nameForm = document.querySelector<HTMLFormElement>("#rename")!;
const username = document.querySelector<HTMLInputElement>("#username")!;
nameForm.addEventListener("toggle", () => {
  if (nameForm.matches(":popover-open")) {
    release();
    username.value = local?.player.name ?? "";
    username.select();
  } else if (document.activeElement === get("identity")) {
    get("identity").blur();
  }
});
nameForm.addEventListener("keydown", e => e.stopPropagation());
nameForm.addEventListener("keyup", e => e.stopPropagation());
nameForm.onsubmit = event => {
  event.preventDefault();
  if (socket?.readyState !== WebSocket.OPEN) return;
  socket.send("name:" + username.value);
  nameForm.hidePopover();
};

const scores = get("scores");
const toggleScores = get("toggleScores");
let showScores: boolean | undefined;
function positionScores() {
  const fits = get("field").getBoundingClientRect().left > 238;
  scores.hidden = !(showScores ?? (fits && match?.phase !== "over"));
  toggleScores.setAttribute("aria-expanded", String(!scores.hidden));
}
toggleScores.onclick = () => {
  toggleScores.blur();
  showScores = !!scores.hidden;
  positionScores();
};
window.addEventListener("resize", positionScores);
window.addEventListener("keydown", event => {
  if (event.code === "KeyB" && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) toggleScores.click();
});

function updateRoster() {
  if (!local) return;
  const humans = [0, 0];
  let watching = 0;
  for (const { player } of players.values()) {
    if (player.spectating) watching++;
    else if (!player.bot) humans[player.team]++;
  }
  const me = local.player;
  leaderboard(match, Array.from(players.values(), view => view.player), me);
  positionScores();
  const selected = me.spectating ? "spectate" : teams[me.team].toLowerCase();
  root.classList.toggle("watching", !!me.spectating || !!me.dead);
  for (const choice of choices) {
    const current = choice.value === selected;
    choice.setAttribute("aria-pressed", String(current));
    const count = humans[Number(choice.dataset.team)];
    const full = !current && choice.value !== "spectate" && count >= teamSize;
    choice.disabled = full && !!me.spectating;
    choice.title = full && !me.spectating ? "Swap tanks with a player on this team" : "";
    write(choice.querySelector("b")!, choice.value === "spectate" ? String(watching) : count + "/" + teamSize);
  }
  const bots = players.size - watching - humans[0] - humans[1];
  status.value = `${players.size - bots} / ${capacity} · ${bots} bot${bots === 1 ? "" : "s"}`;
}
const boostKeys = new Set<string>();
let returns: number[] = [];
let retry = 500;
let timer: number | undefined;

let notice: number | undefined;

function flash(message: string) {
  clearTimeout(notice);
  write(get("notice"), message);
  notice = window.setTimeout(() => write(get("notice"), ""), 1500);
}

function reset() {
  if (admin.matches(":popover-open")) admin.hidePopover();
  for (const p of players.values()) p.remove();
  players.clear();
  renderMissiles([]);
  renderPacks([]);
  mouseFire = spaceFire = xFire = false;
  local = undefined;
  held = 0;
  movementKeys.clear();
  boostKeys.clear();
  root.classList.remove("connected");
  badge.classList.remove("live");
}

function updateRoom(update: Update) {
  if (update.type === "nameError") {
    flash(update.reason);
    return;
  }
  if (update.type === "denied") {
    role = local?.player.spectating ? "spectate" : null;
    flash(update.reason);
    return;
  }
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
    if (update.missiles) renderMissiles(update.missiles);
    if (update.packs) renderPacks(update.type !== "move" && update.match.phase === "over" ? [] : update.packs);
    if (update.returns) returns = update.returns;
    const newRound = update.type === "welcome" || (update.type === "match" && !!update.restarted);
    if (update.type !== "move") {
      offset = update.now - Date.now();
      if (update.type === "match" && (newRound || match.phase !== update.match.phase)) {
        const victor = nexusWinner(update.match.map);
        if (newRound) play("start");
        else if (victor === undefined || local?.player.spectating) play("draw", .8, .22);
        else play(local?.player.team === victor ? "win" : "loss", .85, .22);
      }
      if (!newRound) {
        const damaged = update.match.map.walls.find((w, i) =>
          w.kind === "nexus" && w.hp !== match.map.walls[i]?.hp);
        if (damaged && damaged.team !== undefined) {
          play(damaged.hp ? "hit" : "blast", .8);
          flash(teams[damaged.team] + " Nexus " + (damaged.hp ? `· ${damaged.hp} HP` : "destroyed"));
        }
        const opened = update.match.map.walls.find((w,i) => w.kind === "gate" && w.hp === 0 && match.map.walls[i]?.hp);
        if (opened) {
          const lane = gateLanes.find(l => l.y === opened.y + opened.height/2);
          if (lane) flash(lane.name + " gates down · Route open");
          play("blast", .65);
        }
      }
      renderMap(update.match.map, newRound);
      match = update.match;
      syncAdmin(newRound);
      if (newRound || match.phase === "over") showScores = undefined;
      if (newRound && match.phase === "live") flash("Destroy the enemy Nexus · 6 HP");
      const ids = new Set(update.players.map(p => p.id));
      for (const [id, view] of players) {
        if (ids.has(id)) continue;
        view.remove();
        players.delete(id);
      }
    }
    for (const p of update.players) {
      const self = update.type === "welcome" ? p.id === update.id : p.id === local?.player.id;
      let view = players.get(p.id);
      if (!view) {
        rosterChanged = true;
        view = avatar(p, self);
        players.set(p.id, view);
        if (!p.bot && (self || update.type !== "welcome")) log(p.name + " joined");
      }
      if (p.name !== view.player.name) {
        rosterChanged = true;
        if (self) {
          try { localStorage.setItem("tank-name", p.name); } catch { /* Session only. */ }
          flash("Playing as " + p.name);
        }
      }
      if (!!view.player.spectating !== !!p.spectating || view.player.team !== p.team) {
        log(`${p.name} ${p.spectating ? "is spectating" : "joined " + teams[p.team]}`, p.spectating ? undefined : p.team);
      }
      const relocated = newRound || (!!view.player.dead && !p.dead) || view.player.team !== p.team || !!view.player.concealed !== !!p.concealed;
      if (self) {
        local = view;
        if (relocated || !!view.player.spectating !== !!p.spectating) {
          audio?.resetStreak();
          get("incoming").replaceChildren();
        }
        if (view.player.team !== p.team && !p.spectating) {
          release();
          role = teams[p.team].toLowerCase();
          flash("Switched to " + teams[p.team]);
        }
        if (p.dead || match.phase === "over") release();
      }
      if (!relocated && !p.spectating && match.phase === "live") {
        const before = view.player;
        if (self && !before.spectating && p.heavy && !before.heavy) {
          play("refill", .9);
        }
        if (self && !before.spectating && p.shield && !before.shield) {
          flash("Shield up · Blocks one missile");
          play("refill", .85);
        }
        if (self && !before.spectating && p.hp > before.hp) {
          flash("+1 HP");
          play("refill", .85);
        }
        if (p.ready && p.ready !== before.ready) play(before.heavy ? "launch" : "fire", self ? .75 : .17);
        const burstStarted = p.burstUntil && p.burstUntil !== before.burstUntil;
        if (burstStarted) play("boost", self ? 1 : .21);
        if (self && !p.refillAt && ((before.refillAt ?? 0) > update.now || burstStarted)) {
          flash("Boost refilled!");
          play("refill", .85, .05);
        }
      }
      view.player = p;
      view.move(p, relocated, update.now);
    }
    if (update.type === "welcome") {
      try {
        const saved = localStorage.getItem("tank-name");
        if (saved && saved !== local?.player.name) socket?.send("name:" + saved);
      } catch { /* Session only. */ }
      retry = 500;
      badge.classList.add("live");
      root.classList.add("connected");
    }
    if (update.type === "match") {
      for (const event of update.plays ?? []) {
        const { actor, target, hp, blocked } = event;
        const victim = target ? players.get(target)?.player : undefined;
        const me = local?.player;
        const self = !!target && target === me?.id;
        if (!event.concealed) impactEffect(event, victim, self);
        if (event.detonation) play("blast", actor === me?.id ? 1 : .6);
        if (event.reflected) play("deflect", .25);
        if (!victim || !me) continue;
        const involved = self || actor === me.id;
        if (blocked) play("deflect", involved ? .9 : .25);
        else play(hp === 0 ? "down" : "hit", involved ? 1 : .35);
        if (hp !== 0) continue;
        announceDeath(event, victim, me, !!players.get(actor)?.player.bot);
        audio?.announce(event, me.id, update.now);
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
  if (socket?.readyState === WebSocket.OPEN && local && !local.player.spectating && !local.player.dead && match.phase === "live") {
    socket.send((boost ? "!" : "") + worldKeys(held).toString(16));
  }
}

let mouse: Point | undefined;
let mouseFire = false, spaceFire = false, xFire = false;
function aim() {
  const p = local?.player;
  if (!p || p.dead || p.spectating || match.phase !== "live") return;
  const pointer = aimPoint();
  const angle = pointer ? heading(p, pointer) : p.heading ?? (p.team ? Math.PI : 0);

  if ((mouseFire || spaceFire || xFire) && socket?.readyState === WebSocket.OPEN && canFire(p, time())) {
    socket.send("fire:" + angle);
  }
}
function point(event: PointerEvent) {
  mouse = { x: event.clientX, y: event.clientY };
}
function aimPoint() {
  if (!mouse) return;
  const rect = get("overlay").getBoundingClientRect();
  return unproject({ x: (mouse.x - rect.left) / rect.width, y: (mouse.y - rect.top) / rect.height });
}
window.addEventListener("pointermove", point);
function drawAim(now: number) {
  follow(local?.player, match?.phase === "over");
  const pointer = aimPoint();
  if (local && !local.player.dead && !local.player.spectating && match.phase === "live") {
    local.aim(pointer, match.map, now);
  }
  drawScene(local?.player, returns, time(), match?.phase === "over", pointer);
  requestAnimationFrame(drawAim);
}
requestAnimationFrame(drawAim);
window.addEventListener("contextmenu", event => {
  if (!local || local.player.dead || local.player.spectating || match.phase !== "live") return;
  if (event.target instanceof Element && event.target.closest("input, textarea, select, button, [popover], [contenteditable]")) return;
  event.preventDefault();
});
get("field").addEventListener("pointerdown", event => {
  if (document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
  if (event.button !== 0) return;
  event.preventDefault();
  point(event);
  mouseFire = true;
  aim();
});
window.addEventListener("pointerup", event => { if (event.button === 0) mouseFire = false; });
window.addEventListener("pointercancel", () => { mouseFire = false; });

function steer(event: KeyboardEvent) {
  if (!local || local.player.dead || match.phase !== "live" || local.player.spectating || (event.code === "Space" && event.target instanceof HTMLButtonElement)) return;
  const down = event.type === "keydown";
  if (down && (event.ctrlKey || event.metaKey || event.altKey)) return;
  if (event.code === "KeyR") {
    if (down && !event.repeat && socket?.readyState === WebSocket.OPEN) socket.send("reload");
    return;
  }
  if (event.code === "Space" || event.code === "KeyX") {
    event.preventDefault();
    if (event.code === "KeyX") xFire = down;
    else spaceFire = down;
    if (down && !event.repeat) aim();
    return;
  }
  if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
    if (!down) boostKeys.delete(event.code);
    else if (!event.repeat) {
      boostKeys.add(event.code);
      if (held) sendKeys(true);
    }
    return;
  }
  if (!Object.hasOwn(keys, event.code)) return;
  event.preventDefault();
  if (event.repeat) return;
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
  mouseFire = spaceFire = xFire = false;
  held = 0;
  movementKeys.clear();
  boostKeys.clear();
  sendKeys();
}

window.addEventListener("keydown", steer);
window.addEventListener("keyup", steer);
window.addEventListener("blur", release);
document.addEventListener("visibilitychange", () => { if (document.hidden) release(); });
// Refresh held input so a lost connection cannot leave a tank moving indefinitely.
window.setInterval(() => { if (held) sendKeys(); }, 250);
window.setInterval(() => {
  if (!local) return;
  aim();
  const now = time();
  for (const view of players.values()) view.paint(match.phase === "live");
  paintHotbar(local.player, now, match.phase === "over");
  scoreboard(match, local.player, now);
}, tick);

window.addEventListener("resize", () => {
  for (const view of players.values()) view.move(view.player, true);
});
get("invite").onclick = async () => {
  const link = new URL(location.pathname, location.origin);
  link.searchParams.set("room", room);
  try {
    await navigator.clipboard.writeText(link.href);
    flash("Room link copied");
  } catch {
    release();
    const field = document.createElement("input");
    field.readOnly = true;
    field.value = link.href;
    field.setAttribute("aria-label", "Copy room link");
    field.onblur = () => field.remove();
    field.onkeydown = event => {
      event.stopPropagation();
      if (event.key === "Escape" || event.key === "Enter") field.blur();
    };
    badge.append(field);
    field.select();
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

// Only list syntax is interpreted. Drafts from other players are always text.
const bulletLine = /^( *)([-*+•]) +(.*)$/;

function promptMarkdown(value: string) {
  return value.replace(/^( *)•(?= )/gm, "$1-");
}

function setupComposer(input: HTMLTextAreaElement, form: HTMLFormElement, saveDraft: boolean) {
  const key = "tank-prompt-draft:" + room;
  function resize() {
    input.style.height = "auto";
    input.style.height = input.scrollHeight + "px";
  }
  function update() {
    // One character per marker keeps the caret and selections in place.
    const formatted = input.value.replace(/^( *)[-*+](?= )/gm, "$1•");
    if (formatted !== input.value) {
      const { selectionStart, selectionEnd, selectionDirection } = input;
      input.value = formatted;
      input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    }
    resize();
    if (!saveDraft) return;
    try {
      if (formatted) localStorage.setItem(key, promptMarkdown(formatted));
      else localStorage.removeItem(key);
    } catch { /* Editing still works when storage is unavailable. */ }
  }
  if (saveDraft) {
    try { input.value = (localStorage.getItem(key) ?? "").slice(0, input.maxLength); }
    catch { /* Storage is optional. */ }
  }
  update();
  input.addEventListener("input", event => {
    if (!(event instanceof InputEvent && event.isComposing)) update();
  });
  input.addEventListener("compositionend", update);
  window.addEventListener("resize", resize);
  new ResizeObserver(() => {
    root.style.setProperty("--prompt-height", form.offsetHeight + "px");
  }).observe(form);

  function replace(start: number, end: number, value: string, select = false) {
    if (input.readOnly || input.value.length - (end - start) + value.length > input.maxLength) return;
    input.setRangeText(value, start, end, select ? "select" : "end");
    update();
    if (input.selectionEnd === input.value.length) input.scrollTop = input.scrollHeight;
  }
  function indentLines(outdent: boolean) {
    const { value, selectionStart: from, selectionEnd: to } = input;
    const start = value.slice(0, from).lastIndexOf("\n") + 1;
    const next = value.indexOf("\n", to > from && value[to - 1] === "\n" ? to - 1 : to);
    const end = next < 0 ? value.length : next;
    const lines = value.slice(start, end).split("\n");
    const result = lines.map(line => outdent ? line.replace(/^ {1,2}/, "") : "  " + line).join("\n");
    replace(start, end, result, lines.length > 1);
  }
  input.onkeydown = event => {
    if (event.isComposing || input.readOnly) return;
    if (event.key === "Enter" && event.shiftKey) {
      event.preventDefault();
      replace(input.selectionStart, input.selectionEnd, "\n");
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      form.requestSubmit();
      return;
    }
    const { selectionStart: from, selectionEnd: to, value } = input;
    const start = value.slice(0, from).lastIndexOf("\n") + 1;
    const line = value.slice(start).split("\n", 1)[0];
    const match = bulletLine.exec(line);
    if (!match) return;
    if (event.key === "Tab" && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      indentLines(event.shiftKey);
    } else if (event.key === "Enter" && !event.shiftKey && from === to && from > start + match[1].length + 1) {
      event.preventDefault();
      if (match[3].trim()) replace(from, to, "\n" + match[1] + match[2] + " ");
      else replace(start, start + line.length, "");
    }
  };
  return update;
}

function promptDialog(id: string, back: string) {
  const dialog = document.querySelector<HTMLDialogElement>("#" + id)!;
  dialog.onkeydown = dialog.onkeyup = event => event.stopPropagation();
  get(back).onclick = () => dialog.close();
  return dialog;
}

async function hostQueue(body: object, signal?: AbortSignal): Promise<Snapshot> {
  const response = await fetch("/__local-prompts", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Tank-Prompt": "1" },
    body: JSON.stringify(body), signal,
  });
  if (!response.ok) throw new Error("Queue unavailable");
  return response.json();
}

function setupLog(review: (item: Draft, number?: number, deleting?: boolean) => void) {
  const dialog = promptDialog("auditDialog", "leaveAudit");
  const entries = get("auditEntries");
  const status = get("auditStatus");
  const more = document.querySelector<HTMLButtonElement>("#moreAudit")!;
  const refresh = document.querySelector<HTMLButtonElement>("#refreshAudit")!;
  let before: number | undefined;
  let request: AbortController | undefined;

  async function loadLog(older = false) {
    request?.abort();
    const { signal } = request = new AbortController();
    refresh.disabled = more.disabled = true;
    write(status, "Loading prompts…");
    try {
      const cursor = older ? before : Number.MAX_SAFE_INTEGER;
      // The host may be reviewing a different inbox from the local game.
      const host = ownerPage ? await hostQueue({ action: "list", before: cursor }, signal).catch(() => undefined) : undefined;
      let data: PromptLog;
      if (host?.log) {
        data = host.log;
      } else {
        const response = await fetch("/prompts", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal,
          body: JSON.stringify({ action: "log", before: cursor }),
        });
        if (!response.ok) throw new Error();
        data = await response.json();
      }
      if (signal.aborted) return;
      if (!older) {
        entries.replaceChildren();
        entries.scrollTop = 0;
        const first = host?.first;
        if (first && !data.entries.some(item => item.id === first.id)) {
          const oldest = document.createElement("button");
          oldest.textContent = "Review oldest pending prompt";
          oldest.onclick = () => review(first);
          const remove = document.createElement("button");
          remove.className = "deletePrompt";
          remove.textContent = "Delete oldest pending prompt";
          remove.onclick = () => review(first, undefined, true);
          entries.append(oldest, remove);
        }
      }
      for (const item of data.entries) {
        const card = document.createElement("article");
        const label = document.createElement("strong");
        label.dataset.status = item.status;
        label.textContent = `#${item.number} · ${item.status}`;
        const date = document.createElement("small");
        date.textContent = "Submitted " + new Date(item.submittedAt).toLocaleString();
        if (item.decidedAt) date.textContent += " · Decided " + new Date(item.decidedAt).toLocaleString();
        const text = document.createElement("pre");
        text.textContent = item.text;
        const id = item.id;
        if (host?.log && item.status === "pending" && id) {
          const button = document.createElement("button");
          button.textContent = "Review";
          button.onclick = () => review({ id, text: item.text }, item.number);
          const remove = document.createElement("button");
          remove.className = "deletePrompt";
          remove.textContent = "Delete";
          remove.setAttribute("aria-label", "Delete prompt #" + item.number);
          remove.onclick = () => review({ id, text: item.text }, item.number, true);
          card.append(button, remove);
        }
        card.append(label, date, text);
        entries.append(card);
      }
      before = data.entries.at(-1)?.number;
      more.hidden = !data.more;
      write(status, entries.childElementCount ? "Approved prompts were sent to Codex. Times are local." : "No public prompts yet.");
    } catch {
      if (!signal.aborted) write(status, "Couldn’t load the log. Try Refresh.");
    } finally {
      if (!signal.aborted) refresh.disabled = more.disabled = false;
    }
  }
  if (ownerPage) get("managePrompts").onclick = () => {
    admin.hidePopover();
    get("audit").click();
  };
  get("audit").onclick = () => {
    release();
    dialog.showModal();
    void loadLog();
  };
  dialog.onclose = () => request?.abort();
  refresh.onclick = () => void loadLog();
  more.onclick = () => void loadLog(true);
  return async (message: string) => {
    if (!dialog.open) return;
    await loadLog();
    write(status, message);
  };
}

{
  const form = document.querySelector<HTMLFormElement>("#prompts")!;
  const input = document.querySelector<HTMLTextAreaElement>("#prompt")!;
  const state = get("queueState");
  const dialog = promptDialog("reviewDialog", "leaveReview");
  const draft = get("draft");
  const reviewStatus = get("reviewStatus");
  let reviewing: (Draft & { number?: number }) | undefined;
  const refreshLog = setupLog((item, number, deleting = false) => {
    if (!ownerPage || deciding) return;
    revision++;
    reviewing = { ...item, number };
    const title = number ? "prompt #" + number : "oldest pending prompt";
    write(get("reviewTitle"), (deleting ? "Delete " : "Review ") + title);
    get("approve").hidden = get("reject").hidden = deleting;
    get("deletePrompt").hidden = !deleting;
    draft.textContent = item.text;
    write(reviewStatus, deleting
      ? "This removes the prompt from the queue and public log without sending it to Codex. This cannot be undone."
      : item.text.length + " / 4000 characters · Queuing sends this entire prompt.");
    dialog.showModal();
    draft.scrollTop = 0;
  });
  const submit = document.querySelector<HTMLButtonElement>("#submitPrompt")!;
  const resetComposer = setupComposer(input, form, !ownerPage);
  let deciding = false;
  let revision = 0;
  let receiptTimer = 0;

  function receipt(text: string) {
    write(state, text);
    window.clearTimeout(receiptTimer);
    receiptTimer = window.setTimeout(() => write(state, ""), 4000);
  }

  async function reviewQueue(action: "list" | "approve" | "reject" | "delete") {
    if (!ownerPage || deciding) return;
    const decision = action !== "list";
    const item = dialog.open ? reviewing : undefined;
    if (decision && !item) return;
    const request = ++revision;
    if (decision) {
      deciding = true;
      dialog.querySelectorAll("button").forEach(button => button.disabled = true);
      write(reviewStatus, action === "approve" ? "Queuing prompt…" : action === "delete" ? "Deleting…" : "Rejecting…");
    }
    try {
      const data = await hostQueue({ action, id: decision ? item?.id : undefined, number: item?.number });
      if (request !== revision) return;
      if (decision) {
        dialog.close();
        const message = action === "approve" ? "Queued for Codex" : action === "delete" ? "Prompt deleted" : "Prompt rejected";
        void refreshLog(message);
      } else if (item && dialog.open && (data.first?.id !== item.id || data.first.text !== item.text)) {
        dialog.close();
        void refreshLog("This prompt is no longer pending.");
      }
      write(get("audit"), data.count ? `Prompt log · ${data.count} pending` : "Prompt log");
    } catch {
      if (decision) {
        dialog.close();
        const message = action === "approve" ? "Delivery unconfirmed · Check Codex before retrying" : "Queue changed · Check the log";
        void refreshLog(message);
      }
    } finally {
      if (decision) {
        deciding = false;
        dialog.querySelectorAll("button").forEach(button => button.disabled = false);
      }
    }
  }

  form.addEventListener("focusin", release);
  form.onkeydown = event => {
    event.stopPropagation();
    if (event.key === "Escape") input.blur();
  };
  form.onkeyup = event => event.stopPropagation();
  form.onsubmit = async event => {
    event.preventDefault();
    const text = promptMarkdown(input.value).trim();
    if (!text || submit.disabled) return;
    submit.disabled = input.readOnly = true;
    try {
      const response = await fetch("/prompts", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add", publish: true, text }),
      });
      if (response.status === 201) {
        input.value = "";
        resetComposer();
        receipt("Submitted for host approval");
        void reviewQueue("list");
      } else receipt(response.status === 429 ? "Queue busy · Try again shortly" : "Submission failed · Try again");
    } catch {
      receipt("Submission failed · Try again");
    } finally {
      submit.disabled = input.readOnly = false;
    }
  };
  if (ownerPage) {
    dialog.oncancel = event => { if (deciding) event.preventDefault(); };
    get("approve").onclick = () => void reviewQueue("approve");
    get("deletePrompt").onclick = () => void reviewQueue("delete");
    get("reject").onclick = () => void reviewQueue("reject");
    void reviewQueue("list");
    window.setInterval(() => { if (!document.hidden) void reviewQueue("list"); }, 2500);
  } else {
    dialog.remove();
  }
}
