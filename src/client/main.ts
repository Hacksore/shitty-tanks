import { createCursor } from "./cursor";
import { capacity, roomPattern, tick, type Player, type Update } from "../protocol";

const params = new URLSearchParams(location.search);
const room = params.get("room")?.toLowerCase() ?? "main";
const style = params.get("cursor");
const windows = style === "win" || (style !== "mac" && /^Win/i.test(navigator.platform));
const size = Math.min(5, Math.max(0.25, Number(params.get("size")) || 1));
const root = document.documentElement;
const badge = document.querySelector("aside")!;
const status = document.querySelector("output")!;
const activity = document.querySelector('[role="log"]')!;
badge.querySelector("span")!.textContent = "#" + room;

const peers = new Map<string, { cursor: ReturnType<typeof createCursor>; player: Player }>();
let local: ReturnType<typeof createCursor> | undefined;
let socket: WebSocket | undefined;
let selfId = "";
let position: [number, number] | undefined;
let retry = 500;
let timer: number | undefined;
let dirty = false;

function logActivity(id: string, action: "joined" | "left") {
  const line = document.createElement("div");
  const verb = document.createElement("span");
  verb.className = action;
  verb.textContent = action;
  line.append(`Cursor #${id} `, verb);
  activity.append(line);
  if (activity.childElementCount > 6) activity.firstElementChild!.remove();
}

function showPeer(player: Player, snap = false) {
  const cursor = peers.get(player.id)?.cursor ?? createCursor(player.windows, size);
  cursor.move(player.x * innerWidth, player.y * innerHeight, snap);
  peers.set(player.id, { cursor, player });
}

function reset() {
  for (const { cursor } of peers.values()) cursor.remove();
  peers.clear();
  local?.remove();
  local = undefined;
  selfId = "";
  root.classList.remove("active", "compare");
  badge.classList.remove("live");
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
    if (update.type === "full") {
      full = true;
      status.value = "Full · retrying…";
      return;
    }
    if (update.type === "leave") {
      peers.get(update.id)?.cursor.remove();
      if (peers.delete(update.id)) logActivity(update.id, "left");
    } else {
      if (update.type === "welcome") {
        retry = 500;
        selfId = update.id;
        logActivity(selfId, "joined");
        local = createCursor(windows, size, true);
        const spawn = update.players.find(p => p.id === selfId)!;
        position ??= [spawn.x, spawn.y];
        local.move(position[0] * innerWidth, position[1] * innerHeight);
        dirty = true;
        badge.classList.add("live");
      }
      for (const player of update.players) {
        if (player.id === selfId) continue;
        if (update.type === "move" && !peers.has(player.id)) logActivity(player.id, "joined");
        showPeer(player);
      }
    }
    status.value = `${peers.size + 1} / ${capacity}`;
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
  local?.compare(enabled);
}

function track(event: PointerEvent) {
  if (!event.isPrimary) return;
  const clamp = (n: number) => Math.max(0, Math.min(1, n));
  position = [clamp(event.clientX / innerWidth), clamp(event.clientY / innerHeight)];
  if (!local) return;
  local.move(event.clientX, event.clientY, !root.classList.contains("active"));
  root.classList.add("active");
  compare(event.shiftKey);
  dirty = true;
}

window.setInterval(() => {
  if (dirty && selfId && socket?.readyState === WebSocket.OPEN && !socket.bufferedAmount) {
    socket.send(JSON.stringify(position));
    dirty = false;
  }
}, tick);

window.addEventListener("pointerdown", track);
window.addEventListener("pointermove", track);
for (const type of ["keydown", "keyup"] as const) {
  window.addEventListener(type, event => {
    if (event.key === "Shift") compare(event.shiftKey);
  });
}
function release() {
  root.classList.remove("active");
  compare(false);
}
root.addEventListener("pointerleave", release);
window.addEventListener("blur", release);
window.addEventListener("resize", () => {
  for (const { player } of peers.values()) showPeer(player, true);
  if (position) local?.move(position[0] * innerWidth, position[1] * innerHeight, true);
});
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
