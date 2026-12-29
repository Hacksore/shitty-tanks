import { ammoAt, magazineSize, reloadTime, arenaWidth, arenaHeight, walls, dodgeCooldown, dodgeTime, burstTime, cooldown, type Missile, type Pack, dodging, boosting, pickups, rechargeTime, teams, type Match, type Player, type Point, type Team } from "../protocol";
import { createTank } from "./cursor";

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
  get("field").append(node);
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

const packs: HTMLElement[] = [];
export function renderPacks(points: Pack[]) {
  while (packs.length > points.length) packs.pop()!.remove();
  points.forEach((p, i) => {
    const pack = packs[i] ??= layer(p.kind);
    pack.className = p.kind;
    pack.setAttribute("aria-label", p.kind === "shield" ? "Shield · Blocks one missile" : "Health pack +1 HP");
    pack.style.left = p.x * 100 + "%";
    pack.style.top = p.y * 100 + "%";
  });
}

const bolts = pickups.map(({ x, y }) => {
  const bolt = layer("bolt game");
  bolt.style.left = x * 100 + "%";
  bolt.style.top = y * 100 + "%";
  bolt.setAttribute("aria-hidden", "true");
  return bolt;
});

function countdown(ms: number) {
  return (Math.ceil(ms / 100) / 10).toFixed(1) + "s";
}

function paintSlot(id: string, remaining: number, duration: number, active = false) {
  const slot = get(id);
  const cooling = remaining > 0 && !active;
  slot.classList.toggle("cooling", cooling);
  slot.style.setProperty("--charge", String(cooling ? Math.max(0, 1 - remaining / duration) : 1));
  write(slot.querySelector("span")!, active ? "NOW" : cooling ? countdown(remaining) : "READY");
}

export function paintHotbar(me: Player, returns: number[], now: number, over: boolean) {
  bolts.forEach((bolt, i) => {
    bolt.hidden = over || returns[i] > now;
  });
  get("hotbar").hidden = over;
  if (over || me.spectating || me.dead) return;
  const evade = (me.dodgeUntil ?? 0) - now;
  const ammo = ammoAt(me, now);
  const reload = (me.reloadUntil ?? 0) - now;
  const delay = (me.ready ?? 0) - now;
  paintSlot("missile", reload > 0 ? reload : Math.max(delay, evade),
    reload > 0 ? reloadTime : evade > delay ? dodgeTime : cooldown);
  write(get("weapon"), reload > 0 ? "RELOAD" : "FIRE");
  write(get("rounds"), `${ammo}/${magazineSize}`);
  get("ammo").querySelectorAll("i").forEach((pip, i) => pip.classList.toggle("loaded", i < ammo));
  paintSlot("boost", Math.max((me.refillAt ?? 0) - now, evade), evade > 0 && !me.refillAt ? dodgeTime : rechargeTime, boosting(me, now));
  const dodge = (me.dodgeReady ?? 0) - now;
  const burst = (me.burstUntil ?? 0) - now;
  paintSlot("dodge", Math.max(dodge, burst), burst > dodge ? burstTime : dodgeCooldown, dodging(me, now));
}

const projectiles = new Map<number, HTMLElement>();
export function renderMissiles(missiles: Missile[]) {
  const active = new Set(missiles.map(m => m.id));
  for (const [id, node] of projectiles) {
    if (active.has(id)) continue;
    node.remove();
    projectiles.delete(id);
  }
  for (const m of missiles) {
    let node = projectiles.get(m.id);
    if (!node) {
      node = layer("missile");
      node.dataset.team = String(m.team);
      node.style.transform = `translate(-50%,-50%) rotate(${m.angle}rad)`;
      projectiles.set(m.id, node);
    }
    node.style.left = m.x * 100 + "%";
    node.style.top = m.y * 100 + "%";
  }
}

export function explode(p: Point, team: Team, lethal: boolean) {
  const burst = layer("burst");
  if (!lethal) burst.style.scale = ".32";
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

export function avatar(player: Player, local = false) {
  const tag = layer("tag");
  const health = document.createElement("div");
  health.className = "health";
  const timer = document.createElement("div");
  timer.className = "reloadTimer";
  timer.hidden = true;
  tag.append(health, timer);
  const cursor = createTank(local, tag);
  if (local) tag.classList.add("self");
  let lastTeam: Team | undefined;
  return {
    player, aim: cursor.aim,
    move: cursor.move,
    paint(now: number, live: boolean) {
      const p = this.player;
      if (p.spectating) return;
      if (p.team !== lastTeam) {
        lastTeam = p.team;
        tag.dataset.team = String(p.team);
        cursor.team(p.team);
      }
      tag.classList.toggle("boosting", boosting(p, now));
      tag.classList.toggle("dodging", dodging(p, now));
      tag.classList.toggle("shielded", !!p.shield);
      const remaining = (p.reloadUntil ?? 0) - now;
      timer.hidden = !live || remaining <= 0;
      if (!timer.hidden) {
        write(timer, "RELOAD " + countdown(remaining));
        timer.style.setProperty("--progress", String(Math.max(0, 1 - remaining / reloadTime)));
      }
      health.style.setProperty("--hp", String(p.hp));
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
  write(get("hint"), over ? "Round complete" : me.spectating ? "Spectating" :
    me.dead ? "Eliminated · Watching" : dodging(me, now) ? "Dodging" : `${me.hp} / 3 HP${me.shield ? " · Shield active" : ""}`);
  write(get("rules"), me.spectating ? "Choose a team to replace a bot" :
    me.dead ? "Back next round" : "WASD / HJKL move · Mouse aim · Left click / Space fire");
}


export function leaderboard(match: Match, roster: Player[], me: Player) {
  const score = (p: Player) => match.frags[p.id] ?? 0;
  const ranked = roster.filter(p => !p.spectating)
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
  write(get("myScore"), me.spectating ? "Watching" : score(me) + (score(me) === 1 ? " frag" : " frags"));
  const rows = ranked.map((p, i) => {
    const row = document.createElement("li");
    row.dataset.team = String(p.team);
    if (p.id === me.id) row.setAttribute("aria-current", "true");
    const rank = document.createElement("small");
    rank.textContent = String(i + 1);
    const name = document.createElement("span");
    name.textContent = p.name;
    const badge = document.createElement("small");
    badge.textContent = p.id === me.id ? "YOU" : p.bot ? "BOT" : "";
    const frags = document.createElement("b");
    frags.textContent = String(score(p));
    row.append(rank, name, badge, frags);
    return row;
  });
  get("rankings").replaceChildren(...rows);
}
