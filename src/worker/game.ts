import { canCollect, geometry, spawnInset, spawnRows, durability, type Battlefield, type Block, ammoAt, canFire, magazineSize, reloadTime, maps, obstruction, maxHp, tankRadius, type Missile, type Pack, boosting, burstTime, rechargeTime, pickups, pickupTime, arenaWidth, arenaHeight, heading, keys, speed, tick, cooldown, roundTime, type Point, type Match, type Player, type Play, type Team } from "../protocol.ts";

const empty: Battlefield = { index: 0, walls: [] };

// Generate one half and reflect it so both teams have equal access to cover.
export function generateMap(index: number, random = Math.random): Battlefield {
  const walls: Block[] = [];
  // Each starting tank has permanent cover and space to drive out on either side.
  for (const row of spawnRows) {
    const wall: Block = { kind: "bastion", hp: null, x: spawnInset + 26,
      y: row * arenaHeight - 44, width: 48, height: 88 };
    walls.push(wall, { ...wall, x: arenaWidth - wall.x - wall.width });
  }
  const theme = maps[index];
  const kinds = ["reflector", "crate", "reinforced", "stone", "crate", "crate", "reinforced"] as const;
  for (const kind of kinds.slice(0, theme.pairs)) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const size = kind === "stone" ? 76 : 64;
      const width = kind === "reinforced" && theme.theme === "neon" ? 116 : size;
      const height = kind === "reinforced" && theme.theme === "ice" ? 128 : size;
      const x = Math.round(265 + random() * (arenaWidth / 2 - 301 - width));
      const y = Math.round(58 + random() * (arenaHeight - 116 - height));
      if (pickups.some(p => Math.abs(p.x * arenaWidth - x - width / 2) < width / 2 + 48 &&
          Math.abs(p.y * arenaHeight - y - height / 2) < height / 2 + 48)) continue;
      // On the opening theme every exit lane can be opened by shooting crates.
      if (index === 0 && durability[kind] === null &&
          spawnRows.some(row => Math.abs(row * arenaHeight - 76 - y - height / 2) < height / 2 + 8)) continue;
      if (walls.some(w => x < w.x + w.width + 64 && x + width + 64 > w.x &&
          y < w.y + w.height + 64 && y + height + 64 > w.y)) continue;
      const block = { kind, hp: durability[kind], x, y, width, height };
      walls.push(block, { ...block, x: arenaWidth - width - x });
      break;
    }
  }
  return { index, walls };
}

export function advance(p: Player, held: number, now = Date.now(), boost = false, map: Battlefield = empty) {
  if (p.dead || p.spectating) return false;
  const dx = Number(!!(held & keys.KeyD)) - Number(!!(held & keys.KeyA));
  const dy = Number(!!(held & keys.KeyS)) - Number(!!(held & keys.KeyW));
  return move(p, dx, dy, now, boost, map);
}

function clamp(n: number, size: number) {
  return Math.min(1 - tankRadius / size, Math.max(tankRadius / size, n));
}

function travel(p: Point, dx: number, dy: number, map: Battlefield) {
  dx /= arenaWidth;
  dy /= arenaHeight;
  let x = clamp(p.x + dx, arenaWidth), y = clamp(p.y + dy, arenaHeight);
  const hit = obstruction(p, dx, dy, geometry(map).tankWalls);
  // Sweep the remaining slide too, in case it crosses a second obstacle.
  if (hit?.vertical) {
    x = dx > 0 ? hit.wall.left : hit.wall.right;
    const start = p.y + dy * hit.at;
    const second = obstruction({ x, y: start }, 0, y - start, geometry(map).tankWalls);
    if (second) y = dy > 0 ? second.wall.top : second.wall.bottom;
  } else if (hit) {
    y = dy > 0 ? hit.wall.top : hit.wall.bottom;
    const start = p.x + dx * hit.at;
    const second = obstruction({ x: start, y }, x - start, 0, geometry(map).tankWalls);
    if (second) x = dx > 0 ? second.wall.left : second.wall.right;
  }
  return { x, y };
}

function move(p: Player, dx: number, dy: number, now: number, boost: boolean, map: Battlefield) {
  // A charge commits to its direction, giving opponents a chance to sidestep.
  if (boosting(p, now) && p.heading !== undefined) {
    dx = Math.cos(p.heading);
    dy = Math.sin(p.heading);
  }
  if (!dx && !dy) return false;
  const activate = boost && (p.refillAt ?? 0) <= now && !boosting(p, now);
  const multiplier = activate || boosting(p, now) ? 2.75 : 1;
  // Preserve the old average bot speed without randomly dropping movement ticks.
  const pace = p.bot ? speed * .73 : speed;
  const step = pace * multiplier * tick / 1000 / Math.hypot(dx, dy);
  const { x, y } = travel(p, dx * step, dy * step, map);
  if (x === p.x && y === p.y) return false;
  if (activate) {
    p.burstUntil = now + burstTime;
    p.refillAt = now + rechargeTime;
  }
  if (activate) p.heading = Math.atan2(dy, dx);
  else if (!boosting(p, now)) p.heading = heading(p, { x, y });
  p.x = x;
  p.y = y;
  return true;
}

// Check the entire movement segment so a burst cannot skip over a pickup.
function crosses(p: Point, from: Point, pickup: Point) {
  const dx = (p.x - from.x) * arenaWidth, dy = (p.y - from.y) * arenaHeight;
  const length2 = dx * dx + dy * dy;
  const x = (pickup.x - from.x) * arenaWidth, y = (pickup.y - from.y) * arenaHeight;
  const t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / length2)) : 0;
  return Math.hypot(x - t * dx, y - t * dy) <= 22;
}

export class PowerUps {
  active: Pack[] = [];
  private due: { kind: Pack["kind"]; at: number }[] = [
    { kind: "medkit", at: 0 }, { kind: "medkit", at: 0 },
    { kind: "shield", at: 0 }, { kind: "shield", at: 0 },
  ];

  get waiting() { return this.due.length > 0; }

  spawn(players: Player[], now: number, map: Battlefield = empty) {
    const before = this.active.length;
    const occupied = [...pickups, ...players.filter(p => !p.dead && !p.spectating), ...this.active];
    for (let attempt = 0; attempt < 40; attempt++) {
      const index = this.due.findIndex(item => item.at <= now);
      if (index < 0) break;
      const x = 64 + Math.random() * (arenaWidth - 128);
      const y = 64 + Math.random() * (arenaHeight - 128);
      if (map.walls.some(w => w.hp !== 0 && x >= w.x - 48 && x <= w.x + w.width + 48 &&
          y >= w.y - 48 && y <= w.y + w.height + 48)) continue;
      if (occupied.some(p => Math.hypot(x - p.x * arenaWidth, y - p.y * arenaHeight) < 96)) continue;
      const pack = { kind: this.due[index].kind, x: x / arenaWidth, y: y / arenaHeight };
      this.active.push(pack);
      occupied.push(pack);
      this.due.splice(index, 1);
    }
    return this.active.length !== before;
  }

  collect(p: Player, from: Point, now: number) {
    const index = this.active.findIndex(pack => canCollect(p, pack.kind, now) && crosses(p, from, pack));
    if (index < 0) return false;
    const [{ kind }] = this.active.splice(index, 1);
    if (kind === "shield") p.shield = true;
    else p.hp++;
    this.due.push({ kind, at: now + 8000 + Math.random() * 6000 });
    return true;
  }
}

export function collect(p: Player, from: Point, returns: number[], now: number) {
  if (!canCollect(p, "boost", now)) return false;
  for (const [i, pickup] of pickups.entries()) {
    if (returns[i] > now || !crosses(p, from, pickup)) continue;
    returns[i] = now + pickupTime;
    delete p.refillAt;
    return true;
  }
  return false;
}

export function smallerTeam(players: Player[]): Team {
  return players.filter(p => p.team === 0).length > players.length / 2 ? 1 : 0;
}

export function start(players: Player[], now: number, map: Battlefield = empty): Match {
  const alive: [number, number] = [0, 0];
  for (const p of players) {
    if (p.spectating) continue;
    alive[p.team]++;
    delete p.refillAt;
    delete p.burstUntil;
    delete p.dead;
    delete p.ready;
    delete p.shield;
    delete p.reloadUntil;
    p.ammo = magazineSize;
    p.hp = maxHp;
    p.aim = p.heading;
  }
  return { map, botsEnabled: true, botModes: ["active", "active"], frags: {}, stats: {}, phase: "live", ends: now + roundTime, alive };
}

export function advanceBot(bot: Player, roster: Player[], now: number, map: Battlefield = empty) {
  if (bot.dead || bot.spectating) return false;
  let dx = 0, dy = 0, distance = Infinity;
  for (const rival of roster) {
    if (rival.team === bot.team || rival.dead || rival.spectating) continue;
    const x = (rival.x - bot.x) * arenaWidth, y = (rival.y - bot.y) * arenaHeight;
    const d = Math.hypot(x, y);
    if (d >= distance) continue;
    distance = d;
    dx = x;
    dy = y;
  }
  if (!Number.isFinite(distance)) return false;
  bot.aim = Math.atan2(dy, dx);
  const block = obstruction(bot, dx / arenaWidth, dy / arenaHeight, geometry(map).tankWalls);
  const retreat = !block && distance < 135;
  if (block && !retreat) {
    // Follow the obstructing face toward the shorter detour.
    const { left, right, top, bottom } = block.wall;
    const goLeft = 2 * bot.x + dx / arenaWidth < left + right;
    const goUp = 2 * bot.y + dy / arenaHeight < top + bottom;
    dx = ((block.vertical ? dx > 0 : goLeft) ? left - .015 : right + .015) * arenaWidth - bot.x * arenaWidth;
    dy = ((block.vertical ? goUp : dy > 0) ? top - .02 : bottom + .02) * arenaHeight - bot.y * arenaHeight;
  }
  const turn = Math.atan2(dy, dx) + (retreat ? Math.PI :
    !block && distance < 340 ? 1.35 : !block ? .72 * Math.sin(now / 600 + Number(bot.id.slice(1)) * 2) : 0);
  // Steer continuously instead of flipping between adjacent WASD directions.
  const facing = bot.heading ?? turn;
  const delta = Math.atan2(Math.sin(turn - facing), Math.cos(turn - facing));
  let angle = facing + Math.max(-.65, Math.min(.65, delta));
  if (!block && !retreat && obstruction(bot, 48 * Math.cos(angle) / arenaWidth, 48 * Math.sin(angle) / arenaHeight, geometry(map).tankWalls)) {
    angle = Math.atan2(dy, dx);
  }
  return move(bot, Math.cos(angle), Math.sin(angle), now, false, map);
}

export function statsFor(match: Match, id: string) {
  return match.stats[id] ??= { shots: 0, hits: 0, damage: 0 };
}

export function finish(match: Match, players: Player[], now: number) {
  match.phase = "over";
  // Freeze the final lineup before seats can change during intermission.
  match.results = players.filter(p => !p.spectating).map(({ id, name, team, bot }) => ({
    id, name, team, bot, frags: match.frags[id] ?? 0, ...statsFor(match, id),
  })).sort((a, b) => b.frags - a.frags || b.damage - a.damage || a.name.localeCompare(b.name));
  match.ends = now + 6000;
  for (const p of players) {
    delete p.refillAt;
    delete p.burstUntil;
  }
}

export function reload(p: Player, now: number) {
  const remaining = ammoAt(p, now);
  if (p.dead || p.spectating || !remaining || remaining === magazineSize) return false;
  p.ammo = 0;
  p.reloadUntil = now + reloadTime;
  return true;
}

export function fire(p: Player, id: number, now: number): Missile | undefined {
  if (!canFire(p, now)) return;
  p.ammo = ammoAt(p, now) - 1;
  if (!p.ammo) p.reloadUntil = now + reloadTime;
  else delete p.reloadUntil;
  p.ready = now + (p.bot ? 1450 : cooldown);
  return { id, actor: p.id, name: p.name, team: p.team, x: p.x, y: p.y,
    angle: p.aim ?? p.heading ?? (p.team ? Math.PI : 0) };
}

// Sweep relative to the moving tank so a fast crossing still counts.
function contact(m: Missile, dx: number, dy: number, p: Player, from: Point) {
  const x = (m.x - from.x) * arenaWidth, y = (m.y - from.y) * arenaHeight;
  const vx = (dx + from.x - p.x) * arenaWidth, vy = (dy + from.y - p.y) * arenaHeight;
  const c = x*x + y*y - (tankRadius + 4) ** 2;
  if (c <= 0) return 0;
  const a = vx*vx + vy*vy, b = x*vx + y*vy;
  const disc = b*b - a*c;
  return b < 0 && disc >= 0 ? c / (-b + Math.sqrt(disc)) : Infinity;
}

// Sweep the remaining fraction of the tick after each bank shot. Limit the
// lifetime of missiles trapped between parallel reflectors.
function traceMissile(m: Missile, map: Battlefield, players: Player[], previous: Map<Player, Point>, plays: Play[]) {
  let remaining = 1;
  while (remaining > 0) {
    const distance = 600 * tick / 1000 * remaining;
    const dx = Math.cos(m.angle) * distance / arenaWidth;
    const dy = Math.sin(m.angle) * distance / arenaHeight;
    const cover = obstruction(m, dx, dy, geometry(map).missileWalls);
    let at = cover?.at ?? Infinity;
    let target: Player | undefined;
    for (const p of players) {
      if (p.team === m.team || p.dead || p.spectating) continue;
      const start = previous.get(p);
      const from = start && remaining < 1 ? {
        x: p.x + (start.x - p.x) * remaining, y: p.y + (start.y - p.y) * remaining,
      } : start ?? p;
      const t = contact(m, dx, dy, p, from);
      if (t <= 1 && t < at) {
        at = t;
        target = p;
      }
    }
    m.x += dx * Math.min(at, 1);
    m.y += dy * Math.min(at, 1);
    if (at === Infinity) return;
    if (target || cover?.wall.block.kind !== "reflector" || (m.bounces ?? 0) >= 6) return { target, cover };
    plays.push({ actor: m.actor, name: m.name, team: m.team, angle: m.angle,
      reflected: true, hit: { x: m.x, y: m.y } });
    m.bounces = (m.bounces ?? 0) + 1;
    m.angle = cover.vertical ? Math.PI - m.angle : -m.angle;
    remaining *= 1 - at;
  }
}

export function simulate(match: Match, players: Player[], previous: Map<Player, Point>, missiles: Missile[], now: number) {
  const plays: Play[] = [];
  if (match.phase !== "live" || now >= match.ends) return plays;
  const pushes = new Map<Player, Point>();
  let kept = 0;
  for (const m of missiles) {
    const collision = traceMissile(m, match.map, players, previous, plays);
    if (!collision) {
      if (m.x >= 0 && m.x <= 1 && m.y >= 0 && m.y <= 1) missiles[kept++] = m;
      continue;
    }
    const { target, cover } = collision;
    if (!target && cover && cover.wall.block.hp !== null) cover.wall.block.hp--;
    const blocked = target?.shield;
    if (target && target.id !== m.actor) {
      const stats = statsFor(match, m.actor);
      stats.hits++;
      if (!blocked) stats.damage++;
    }
    if (target && blocked) delete target.shield;
    else if (target && --target.hp === 0) {
      target.dead = true;
      match.alive[target.team]--;
      if (m.actor !== target.id) match.frags[m.actor] = (match.frags[m.actor] ?? 0) + 1;
    }
    if (target && !target.dead && !blocked) {
      const push = pushes.get(target) ?? { x: 0, y: 0 };
      push.x += Math.cos(m.angle) * 14;
      push.y += Math.sin(m.angle) * 14;
      pushes.set(target, push);
    }
    plays.push({ angle: m.angle, actor: m.actor, name: m.name, team: m.team, target: target?.id,
      teamWipe: target?.dead && match.alive[target.team] === 0, blocked, hp: target?.hp, hit: { x: m.x, y: m.y } });
  }
  // Resolve the whole volley against the same movement paths before applying recoil.
  for (const [tank, push] of pushes) {
    if (!tank.dead) Object.assign(tank, travel(tank, push.x, push.y, match.map));
  }
  missiles.length = kept;
  // An unoccupied side in a humans-only room is not a team wipe.
  if (plays.some(play => play.teamWipe)) {
    missiles.length = 0;
    finish(match, players, now);
  }
  return plays;
}
