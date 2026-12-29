import { walls, cursorScale, clashCooldown, dodging, dodgeCooldown, dodgeTime, type Dodge, boosting, burstTime, rechargeTime, pickups, pickupTime, arenaWidth, arenaHeight, heading, keys, speed, tick, impact, cooldown, roundTime, type Point, type Match, type Player, type Play, type Team } from "../protocol.ts";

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

function clamp(n: number) {
  return Math.min(1, Math.max(0, n));
}

// Sweep the cursor center against walls expanded by its body half-width.
const padding = 8 * cursorScale;
const bounds = walls.map(w => ({
  left: (w.x - padding) / arenaWidth, right: (w.x + w.width + padding) / arenaWidth,
  top: (w.y - padding) / arenaHeight, bottom: (w.y + w.height + padding) / arenaHeight,
}));

function obstruction(p: Point, dx: number, dy: number) {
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
  let x = clamp(p.x + dx), y = clamp(p.y + dy);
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
export function collect(p: Player, from: Point, returns: number[], now: number) {
  if ((p.refillAt ?? 0) <= now) return false;
  const dx = (p.x - from.x) * arenaWidth, dy = (p.y - from.y) * arenaHeight;
  const length2 = dx * dx + dy * dy;
  for (const [i, pickup] of pickups.entries()) {
    if (returns[i] > now) continue;
    const x = (pickup.x - from.x) * arenaWidth, y = (pickup.y - from.y) * arenaHeight;
    const t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / length2)) : 0;
    if (Math.hypot(x - t * dx, y - t * dy) > 22) continue;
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
    delete p.clashed;
  }
  return { phase: "live", ends: now + roundTime, alive };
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
  // Arc around the nearest opponent, then commit to a straight charge.
  const retreat = (bot.ready ?? 0) > now;
  const block = obstruction(bot, dx / arenaWidth, dy / arenaHeight);
  if (block && !retreat) {
    // Follow the obstructing face toward the shorter detour.
    const { left, right, top, bottom } = block.wall;
    const goLeft = 2 * bot.x + dx / arenaWidth < left + right;
    const goUp = 2 * bot.y + dy / arenaHeight < top + bottom;
    dx = ((block.vertical ? dx > 0 : goLeft) ? left - .015 : right + .015) * arenaWidth - bot.x * arenaWidth;
    dy = ((block.vertical ? goUp : dy > 0) ? top - .02 : bottom + .02) * arenaHeight - bot.y * arenaHeight;
  }
  const turn = Math.atan2(dy, dx) + (retreat ? Math.PI :
    !block && distance > 125 ? .72 * Math.sin(now / 600 + Number(bot.id.slice(1)) * 2) : 0);
  // Steer continuously instead of flipping between adjacent WASD directions.
  const facing = bot.heading ?? turn;
  const delta = Math.atan2(Math.sin(turn - facing), Math.cos(turn - facing));
  let angle = facing + Math.max(-.65, Math.min(.65, delta));
  if (!block && !retreat && obstruction(bot, 48 * Math.cos(angle) / arenaWidth, 48 * Math.sin(angle) / arenaHeight)) {
    angle = Math.atan2(dy, dx);
  }
  const boost = !block && !retreat && Math.abs(delta) < .35 && distance < 140 && Math.random() < .1;
  return move(bot, Math.cos(angle), Math.sin(angle), now, boost);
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

// Project actual displacement onto the line between cursors. A glancing
// approach contributes less than a direct charge at the same speed.
function closingSpeed(from: Point, to: Point, rival: Point) {
  const x = (rival.x - from.x) * arenaWidth, y = (rival.y - from.y) * arenaHeight;
  return ((to.x - from.x) * arenaWidth * x + (to.y - from.y) * arenaHeight * y) /
    Math.max(.001, Math.hypot(x, y));
}

function repel(p: Player, from: Point, other: Point, now: number) {
  const angle = heading(other, from);
  Object.assign(p, travel(from, Math.cos(angle) * 36, Math.sin(angle) * 36));
  p.ready = now + clashCooldown;
  p.clashed = true;
  delete p.burstUntil;
}

export function collisions(match: Match, players: Player[], previous: Map<Player, Point>, now: number) {
  const plays: Play[] = [];
  if (match.phase !== "live" || now >= match.ends) return plays;
  const contacts: { actor: Player; target: Player; at: number; clash: boolean; duel: boolean }[] = [];
  const active = players.filter(p => !p.dead && !p.spectating && !dodging(p, now));
  for (let i = 0; i < active.length; i++) {
    const a = active[i], fromA = previous.get(a) ?? a;
    for (const b of active.slice(i + 1)) {
      if (a.team === b.team) continue;
      const fromB = previous.get(b) ?? b;
      const ab = (a.ready ?? 0) > now ? Infinity : impact(fromA, a, b, fromB);
      const ba = (b.ready ?? 0) > now ? Infinity : impact(fromB, b, a, fromA);
      const at = Math.min(ab, ba);
      if (at === Infinity) continue;
      const duel = ab !== Infinity && ba !== Infinity;
      const powerA = closingSpeed(fromA, a, fromB), powerB = closingSpeed(fromB, b, fromA);
      const clash = duel && Math.abs(powerA - powerB) <= .08 * Math.max(powerA, powerB);
      const wins = duel ? powerA >= powerB : ab < ba;
      contacts.push({ actor: wins ? a : b, target: wins ? b : a, at, clash, duel });
    }
  }
  contacts.sort((a, b) => a.at - b.at);
  const bounced = new Set<Player>();
  for (const { actor, target, clash, duel } of contacts) {
    if (actor.dead || target.dead || bounced.has(actor) || bounced.has(target) || (actor.ready ?? 0) > now) continue;
    if (clash) {
      const a = previous.get(actor)!, b = previous.get(target)!;
      const hit = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      repel(actor, a, b, now);
      repel(target, b, a, now);
      bounced.add(actor);
      bounced.add(target);
      plays.push({ actor: actor.id, target: target.id, hit, clash: true });
      continue;
    }
    plays.push({ actor: actor.id, target: target.id, hit: { x: target.x, y: target.y }, duel });
    target.dead = true;
    actor.ready = now + cooldown;
    delete actor.clashed;
    if (--match.alive[target.team] === 0) {
      finish(match, players, now);
      break;
    }
  }
  return plays;
}
