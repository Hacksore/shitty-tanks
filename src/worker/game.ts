import { ammoAt, canFire, magazineSize, reloadTime, walls, maxHp, tankRadius, type Missile, type Pack, dodging, dodgeCooldown, dodgeTime, type Dodge, boosting, burstTime, rechargeTime, pickups, pickupTime, arenaWidth, arenaHeight, heading, keys, speed, tick, cooldown, roundTime, type Point, type Match, type Player, type Play, type Team } from "../protocol.ts";

export function advance(p: Player, held: number, now = Date.now(), boost = false, dodge?: Dodge) {
  if (p.dead || p.spectating) return false;
  const dx = Number(!!(held & keys.KeyD)) - Number(!!(held & keys.KeyA));
  const dy = Number(!!(held & keys.KeyS)) - Number(!!(held & keys.KeyW));
  if (dodge && !boosting(p, now) && (p.dodgeReady ?? 0) <= now) {
    const facing = dx || dy ? Math.atan2(dy, dx) : p.heading ?? (p.team ? Math.PI : 0);
    const side = dodge === "q" ? -1 : 1;
    const { x, y } = travel(p, -side * Math.sin(facing) * 104, side * Math.cos(facing) * 104);
    if (Math.hypot((x - p.x) * arenaWidth, (y - p.y) * arenaHeight) >= 1) {
      p.x = x;
      p.y = y;
      p.heading = facing;
      p.dodgeUntil = now + dodgeTime;
      p.dodgeReady = now + dodgeCooldown;
      return true;
    }
  }
  return move(p, dx, dy, now, boost);
}

function clamp(n: number, size: number) {
  return Math.min(1 - tankRadius / size, Math.max(tankRadius / size, n));
}

const expanded = (padding: number) => walls.map(w => ({
  left: (w.x - padding) / arenaWidth, right: (w.x + w.width + padding) / arenaWidth,
  top: (w.y - padding) / arenaHeight, bottom: (w.y + w.height + padding) / arenaHeight,
}));

const tankWalls = expanded(tankRadius);
const missileWalls = expanded(4);

function obstruction(p: Point, dx: number, dy: number, bounds = tankWalls) {
  let nearest;
  for (const wall of bounds) {
    const { left, right, top, bottom } = wall;
    if (!dx && (p.x <= left || p.x >= right)) continue;
    if (!dy && (p.y <= top || p.y >= bottom)) continue;
    const tx = dx ? ((dx > 0 ? left : right) - p.x) / dx : -Infinity;
    const ty = dy ? ((dy > 0 ? top : bottom) - p.y) / dy : -Infinity;
    const exitX = dx ? ((dx > 0 ? right : left) - p.x) / dx : Infinity;
    const exitY = dy ? ((dy > 0 ? bottom : top) - p.y) / dy : Infinity;
    const at = Math.max(tx, ty);
    if (at >= 0 && at < Math.min(1, exitX, exitY) && (!nearest || at < nearest.at)) {
      nearest = { wall, at, vertical: tx > ty };
    }
  }
  return nearest;
}

function travel(p: Point, dx: number, dy: number) {
  dx /= arenaWidth;
  dy /= arenaHeight;
  let x = clamp(p.x + dx, arenaWidth), y = clamp(p.y + dy, arenaHeight);
  const hit = obstruction(p, dx, dy);
  // Even the longest sidestep is shorter than the gap between dividers.
  if (hit?.vertical) x = dx > 0 ? hit.wall.left : hit.wall.right;
  else if (hit) y = dy > 0 ? hit.wall.top : hit.wall.bottom;
  return { x, y };
}

function move(p: Player, dx: number, dy: number, now: number, boost: boolean) {
  // A charge commits to its direction, giving opponents a chance to sidestep.
  if (boosting(p, now) && p.heading !== undefined) {
    dx = Math.cos(p.heading);
    dy = Math.sin(p.heading);
  }
  if (!dx && !dy) return false;
  const activate = boost && !dodging(p, now) && (p.refillAt ?? 0) <= now && !boosting(p, now);
  const multiplier = activate || boosting(p, now) ? 2.75 : 1;
  // Preserve the old average bot speed without randomly dropping movement ticks.
  const pace = p.bot ? speed * .73 : speed;
  const step = pace * multiplier * tick / 1000 / Math.hypot(dx, dy);
  const { x, y } = travel(p, dx * step, dy * step);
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

  spawn(players: Player[], now: number) {
    const before = this.active.length;
    const occupied = [...pickups, ...players.filter(p => !p.dead && !p.spectating), ...this.active];
    for (let attempt = 0; attempt < 40; attempt++) {
      const index = this.due.findIndex(item => item.at <= now);
      if (index < 0) break;
      const x = 64 + Math.random() * (arenaWidth - 128);
      const y = 64 + Math.random() * (arenaHeight - 128);
      if (walls.some(w => x >= w.x - 48 && x <= w.x + w.width + 48 &&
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
    if (p.dead || p.spectating) return false;
    const index = this.active.findIndex(pack =>
      (pack.kind === "shield" ? !p.shield : p.hp < maxHp) && crosses(p, from, pack));
    if (index < 0) return false;
    const [{ kind }] = this.active.splice(index, 1);
    if (kind === "shield") p.shield = true;
    else p.hp++;
    this.due.push({ kind, at: now + 8000 + Math.random() * 6000 });
    return true;
  }
}

export function collect(p: Player, from: Point, returns: number[], now: number) {
  if ((p.refillAt ?? 0) <= now) return false;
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

export function start(players: Player[], now: number): Match {
  const alive: [number, number] = [0, 0];
  for (const p of players) {
    if (p.spectating) continue;
    alive[p.team]++;
    delete p.refillAt;
    delete p.burstUntil;
    delete p.dodgeUntil;
    delete p.dodgeReady;
    delete p.dead;
    delete p.ready;
    delete p.shield;
    delete p.reloadUntil;
    p.ammo = magazineSize;
    p.hp = maxHp;
    p.aim = p.heading;
  }
  return { frags: {}, phase: "live", ends: now + roundTime, alive };
}

export function advanceBot(bot: Player, roster: Player[], now: number) {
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
  const block = obstruction(bot, dx / arenaWidth, dy / arenaHeight);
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
  if (!block && !retreat && obstruction(bot, 48 * Math.cos(angle) / arenaWidth, 48 * Math.sin(angle) / arenaHeight)) {
    angle = Math.atan2(dy, dx);
  }
  return move(bot, Math.cos(angle), Math.sin(angle), now, false);
}

export function finish(match: Match, players: Player[], now: number) {
  match.phase = "over";
  match.ends = now + 6000;
  for (const p of players) {
    delete p.refillAt;
    delete p.burstUntil;
    delete p.dodgeUntil;
    delete p.dodgeReady;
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

export function simulate(match: Match, players: Player[], previous: Map<Player, Point>, missiles: Missile[], now: number) {
  const plays: Play[] = [];
  if (match.phase !== "live" || now >= match.ends) return plays;
  let kept = 0;
  for (const m of missiles) {
    const dx = Math.cos(m.angle) * 600 * tick / 1000 / arenaWidth;
    const dy = Math.sin(m.angle) * 600 * tick / 1000 / arenaHeight;
    let at = obstruction(m, dx, dy, missileWalls)?.at ?? Infinity;
    let target: Player | undefined;
    for (const p of players) {
      if (p.team === m.team || p.dead || p.spectating || dodging(p, now)) continue;
      const t = contact(m, dx, dy, p, previous.get(p) ?? p);
      if (t <= 1 && t < at) {
        at = t;
        target = p;
      }
    }
    m.x += dx * Math.min(at, 1);
    m.y += dy * Math.min(at, 1);
    if (at === Infinity) {
      if (m.x >= 0 && m.x <= 1 && m.y >= 0 && m.y <= 1) missiles[kept++] = m;
      continue;
    }
    const blocked = target?.shield;
    if (target && blocked) delete target.shield;
    else if (target && --target.hp === 0) {
      target.dead = true;
      match.alive[target.team]--;
      if (m.actor !== target.id) match.frags[m.actor] = (match.frags[m.actor] ?? 0) + 1;
    }
    plays.push({ actor: m.actor, name: m.name, team: m.team, target: target?.id,
      blocked, hp: target?.hp, hit: { x: m.x, y: m.y } });
  }
  missiles.length = kept;
  if (match.alive.includes(0)) {
    missiles.length = 0;
    finish(match, players, now);
  }
  return plays;
}
