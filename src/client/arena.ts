import { ammoAt, magazineSize, reloadTime, arenaWidth, arenaHeight, maps, durability, type Battlefield, type Point, heading, guideLength, type Play, dodgeCooldown, dodgeTime, burstTime, cooldown, type Missile, type Pack, dodging, boosting, pickups, rechargeTime, teams, type Match, type Player, type Team } from "../protocol";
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

const obstacles: HTMLElement[] = [];
export function renderMap(map: Battlefield, reset: boolean) {
  const { name, theme } = maps[map.index];
  if (reset) {
    document.body.dataset.theme = theme;
    write(get("mapName"), name);
    get("field").querySelectorAll(".wall, .burst").forEach(node => node.remove());
    obstacles.length = 0;
    get("combat").replaceChildren();
    get("incoming").textContent = "";
  }
  map.walls.forEach(({ x, y, width, height, kind, hp }, i) => {
    let wall = obstacles[i];
    if (!wall) {
      wall = obstacles[i] = layer("wall game " + kind);
      if (kind === "bastion") wall.dataset.team = x < arenaWidth / 2 ? "0" : "1";
      wall.style.left = x / arenaWidth * 100 + "%";
      wall.style.top = y / arenaHeight * 100 + "%";
      wall.style.width = width / arenaWidth * 100 + "%";
      wall.style.height = height / arenaHeight * 100 + "%";
      wall.setAttribute("aria-hidden", "true");
    }
    const damage = hp === null ? 0 : durability[kind]! - hp;
    if (wall.dataset.damage === String(damage)) return;
    wall.dataset.damage = String(damage);
    wall.style.setProperty("--cracks", String(Math.min(1, damage * .48)));
    if (damage && hp && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      wall.animate([{ filter: "brightness(2.5)" }, { filter: "none" }], 180);
    }
    wall.hidden = hp === 0;
  });
}

let incomingTimer = 0;
export function announceDeath(event: Play, victim: Player, me: Player, shooterBot: boolean) {
  if (shooterBot && victim.bot) return;
  const row = document.createElement("div");
  function label(id: string, name: string, team: Team) {
    const node = document.createElement("b");
    node.dataset.team = String(id === me.id ? me.team : team);
    node.classList.toggle("self", id === me.id);
    node.classList.toggle("bot", !!(id === victim.id ? victim.bot : shooterBot));
    node.textContent = name;
    return node;
  }
  const action = " eliminated ";
  row.append(label(event.actor, event.name, event.team), action, label(victim.id, victim.name, victim.team));
  const feed = get("combat");
  feed.prepend(row);
  if (feed.childElementCount > 5) feed.lastElementChild!.remove();
  window.setTimeout(() => row.remove(), 4200);
  if (victim.id !== me.id) return;
  const notice = get("incoming");
  clearTimeout(incomingTimer);
  const title = document.createElement("strong");
  title.textContent = "Eliminated";
  notice.replaceChildren(title, "by ", label(event.actor, event.name, event.team));
  incomingTimer = window.setTimeout(() => notice.replaceChildren(), 1700);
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

const hotbar = get("hotbar");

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
  hotbar.hidden = over || !!me.spectating || !!me.dead;
  if (hotbar.hidden) return;
  const evade = (me.dodgeUntil ?? 0) - now;
  const ammo = ammoAt(me, now);
  const reload = (me.reloadUntil ?? 0) - now;
  const delay = (me.ready ?? 0) - now;
  paintSlot("missile", reload > 0 ? reload : Math.max(delay, evade),
    reload > 0 ? reloadTime : evade > delay ? dodgeTime : cooldown);
  get("missile").classList.toggle("reloading", reload > 0);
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

export function impactEffect(play: Play, victim?: Player, self = false) {
  const lethal = play.hp === 0;
  const center = lethal && victim ? victim : play.hit;
  const burst = layer("burst " + (lethal ? "wreck" : play.blocked ? "deflect" : victim ? "strike" : "ricochet"));
  burst.dataset.team = String(victim?.team ?? play.team);
  burst.style.left = center.x * 100 + "%";
  burst.style.top = center.y * 100 + "%";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduced) {
    if (lethal && self) {
      get("field").animate(["0 0", "-15px 8px", "12px -9px", "-10px -5px", "7px 6px",
        "-3px 2px", "2px -1px", "0 0"].map(translate => ({ translate })), { duration: 410 });
    }
    const count = lethal ? 44 : victim ? 24 : 11;
    for (let i = 0; i < count; i++) {
      const spark = document.createElement("i");
      const angle = lethal ? i * 2 * Math.PI / count : play.angle + Math.PI + (Math.random() - .5) * 2.8;
      spark.style.setProperty("--angle", angle + "rad");
      spark.style.setProperty("--range", (lethal ? 3 + Math.random() * 8 : 1 + Math.random() * 3) + "cqw");
      spark.style.animationDuration = (lethal ? 450 + Math.random() * 400 : 160 + Math.random() * 160) + "ms";
      burst.append(spark);
    }
  }
  window.setTimeout(() => burst.remove(), lethal ? 1150 : 400);
}

export function avatar(player: Player, local = false) {
  const tag = layer("tag");
  const health = document.createElement("div");
  health.className = "health";
  const timer = document.createElement("div");
  timer.className = "reloadTimer";
  timer.hidden = true;
  tag.append(health, timer);
  const guide = local ? document.createElement("div") : undefined;
  if (guide) {
    guide.className = "aimGuide";
    tag.prepend(guide);
  }
  const cursor = createTank(local, tag);
  if (local) {
    tag.classList.add("self");
    tag.append(hotbar);
  }
  let lastTeam: Team | undefined;
  let shownAngle = player.heading ?? 0;
  let lastAim = 0;
  return {
    player,
    aim(pointer: Point | undefined, map: Battlefield, now: number) {
      const origin = cursor.center;
      let angle = this.player.heading ?? 0;
      if (pointer) {
        const distance = Math.hypot((pointer.x - origin.x) * arenaWidth, (pointer.y - origin.y) * arenaHeight);
        angle = distance < 16 ? shownAngle : heading(origin, pointer);
      }
      const delta = angle - shownAngle;
      const weight = 1 - Math.exp(-Math.max(0, now - lastAim) / 32);
      shownAngle += Math.atan2(Math.sin(delta), Math.cos(delta)) * weight;
      lastAim = now;
      cursor.aim(shownAngle);
      if (!guide) return;
      guide.style.transform = `rotate(${shownAngle}rad)`;
      guide.style.width = guideLength(origin, shownAngle, map) / arenaWidth * 100 + "cqw";
    },
    move: cursor.move,
    paint(now: number, live: boolean) {
      const p = this.player;
      if (guide) guide.hidden = !live;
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
      timer.hidden = local || !live || remaining <= 0;
      if (!timer.hidden) {
        write(timer, "RELOAD " + countdown(remaining));
        timer.style.setProperty("--progress", String(Math.max(0, 1 - remaining / reloadTime)));
      }
      health.style.setProperty("--hp", String(p.hp));
      const label = p.name + (p.bot ? " · BOT" : "");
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
  write(get("identity"), (me.spectating ? "Watching" : teams[me.team]) + " / " + me.name);
  const team = me.spectating ? "watch" : String(me.team);
  if (get("identity").dataset.team !== team) get("identity").dataset.team = team;
  write(get("winner"), winner);
  write(get("rematch"), "Next round in " + secs + "s");
  write(get("hint"), over ? "Round complete" : me.spectating ? "Spectating" :
    me.dead ? "Eliminated · Watching" : dodging(me, now) ? "Jumping" : `${me.hp} / 3 HP`);
  write(get("rules"), me.spectating ? "Choose a team to replace a bot" :
    me.dead ? "Back next round" : "WASD / ↑↓←→ move · Click / Space / X fire · R reload · Shift boost · Q / E jump");
}


export function leaderboard(match: Match, roster: Player[], me: Player) {
  get("banner").hidden = !match.results;
  if (match.results) {
    const results = match.results.map(p => {
      const row = document.createElement("tr");
      row.dataset.team = String(p.team);
      if (p.id === me.id) row.setAttribute("aria-current", "true");
      const label = p.name + (p.bot ? " · BOT" : "");
      const accuracy = p.shots ? Math.round(100 * p.hits / p.shots) + "%" : "—";
      for (const value of [label, p.frags, p.damage, p.shots, p.hits, accuracy]) {
        row.insertCell().textContent = String(value);
      }
      return row;
    });
    get("results").replaceChildren(...results);
  }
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
    badge.textContent = p.bot ? "BOT" : "";
    const frags = document.createElement("b");
    frags.textContent = String(score(p));
    row.append(rank, name, badge, frags);
    return row;
  });
  get("rankings").replaceChildren(...rows);
}
