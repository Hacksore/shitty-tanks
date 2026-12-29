import { arenaWidth, arenaHeight, walls, dodgeCooldown, dodgeTime, burstTime, cooldown, clashCooldown, dodging, boosting, pickups, rechargeTime, teams, type Match, type Player, type Point, type Team } from "../protocol";
import { createCursor } from "./cursor";

export const get = (id: string) => document.getElementById(id)!;
export function write(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text;
}
export function log(text: string, team?: Team) {
  const line = document.createElement("div");
  if (team !== undefined) line.dataset.team = String(team);
  line.textContent = text;
  const feed = get("feed");
  feed.append(line);
  if (feed.childElementCount > 6) feed.firstElementChild!.remove();
}

function layer(name: string) {
  const node = document.createElement("div");
  node.className = name;
  document.body.append(node);
  return node;
}

for (const { x, y, width, height } of walls) {
  const wall = layer("wall game");
  wall.style.left = x / arenaWidth * 100 + "%";
  wall.style.top = y / arenaHeight * 100 + "%";
  wall.style.width = width / arenaWidth * 100 + "%";
  wall.style.height = height / arenaHeight * 100 + "%";
  wall.setAttribute("aria-hidden", "true");
}

const bolts = pickups.map(({ x, y }) => {
  const bolt = layer("bolt game");
  bolt.style.left = x * 100 + "%";
  bolt.style.top = y * 100 + "%";
  bolt.setAttribute("aria-hidden", "true");
  return bolt;
});

function paintSlot(id: string, remaining: number, duration: number, active = false) {
  const slot = get(id);
  const cooling = remaining > 0 && !active;
  slot.classList.toggle("cooling", cooling);
  slot.style.setProperty("--charge", String(cooling ? Math.max(0, 1 - remaining / duration) : 1));
  write(slot.querySelector("span")!, active ? "NOW" : cooling ?
    (Math.ceil(remaining / 100) / 10).toFixed(1) + "s" : "READY");
}

export function paintHotbar(me: Player, returns: number[], now: number, over: boolean) {
  bolts.forEach((bolt, i) => {
    bolt.hidden = over || returns[i] > now;
  });
  get("hotbar").hidden = over;
  if (over || me.spectating || me.dead) return;
  const evade = (me.dodgeUntil ?? 0) - now;
  const reload = (me.ready ?? 0) - now;
  paintSlot("ram", Math.max(reload, evade), evade > reload ? dodgeTime : me.clashed ? clashCooldown : cooldown);
  paintSlot("boost", Math.max((me.refillAt ?? 0) - now, evade), evade > 0 && !me.refillAt ? dodgeTime : rechargeTime, boosting(me, now));
  const dodge = (me.dodgeReady ?? 0) - now;
  const burst = (me.burstUntil ?? 0) - now;
  paintSlot("dodge", Math.max(dodge, burst), burst > dodge ? burstTime : dodgeCooldown, dodging(me, now));
}

export function explode(p: Point, team: Team) {
  const burst = layer("burst");
  burst.dataset.team = String(team);
  burst.style.left = p.x * 100 + "%";
  burst.style.top = p.y * 100 + "%";
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (let i = 0; i < 22; i++) {
      const spark = document.createElement("i");
      spark.style.setProperty("--angle", (i * 360 / 22) + "deg");
      spark.style.setProperty("--range", 48 + Math.random() * 94 + "px");
      burst.append(spark);
    }
  }
  window.setTimeout(() => burst.remove(), 800);
}

export function avatar(player: Player, size: number, local = false) {
  const tag = layer("tag");
  tag.style.setProperty("--gap", Math.max(16, 13 * size + 3) + "px");
  const cursor = createCursor(player.windows, size, local, tag);
  if (local) tag.classList.add("self");
  let lastTeam: Team | undefined;
  return {
    player, cursor,
    move: cursor.move,
    paint(now: number) {
      const p = this.player;
      if (p.spectating) return;
      if (p.team !== lastTeam) {
        lastTeam = p.team;
        tag.dataset.team = String(p.team);
        cursor.team(p.team);
      }
      tag.classList.toggle("boosting", boosting(p, now));
      tag.classList.toggle("dodging", dodging(p, now));
      tag.classList.toggle("recovering", (p.ready ?? 0) > now);
      const label = local ? "YOU" : p.name + (p.bot ? " · BOT" : "");
      if (tag.dataset.label !== label) tag.dataset.label = label;
    },
    remove() {
      tag.remove();
      cursor.remove();
    }
  };
}

export function scoreboard(match: Match, me: Player, now: number) {
  const { phase, alive, ends } = match;
  const secs = Math.max(0, Math.ceil((ends - now) / 1000));
  const over = phase === "over";
  const winner = alive[0] === alive[1] ? "Draw" : teams[alive[0] > alive[1] ? 0 : 1] + " wins";
  write(get("clock"), Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0"));
  write(get("mode"), over ? "Rematch" : "Alive");
  write(get("volt"), String(alive[0]));
  write(get("ember"), String(alive[1]));
  write(get("identity"), me.spectating ? "Spectating" : teams[me.team] + " / " + me.name);
  const team = me.spectating ? "watch" : String(me.team);
  if (get("identity").dataset.team !== team) get("identity").dataset.team = team;
  write(get("banner"), over ? winner + " · New round in " + secs : "");
  const reload = (me.ready ?? 0) - now;
  write(get("hint"), over ? "Round complete" : me.spectating ? "Spectating" :
    me.dead ? "Eliminated · Watching" : dodging(me, now) ? "Dodging" : reload > 0 ? "Recovering · " + (reload / 1000).toFixed(1) + "s" :
    "Faster charges win · Equal hits bounce");
  write(get("rules"), me.spectating ? "Choose a team to replace a bot" :
    me.dead ? "Back next round" : "WASD / HJKL move · Q left / E right relative to facing");
}
