import { boosting, burstTime, rechargeTime, pickups, pickupTime, arenaWidth, arenaHeight, heading, keys, speed, tick, impact, cooldown, goal, respawn, roundTime, type Point, type Match, type Player, type Play, type Team } from "../protocol.ts";

export function advance(p: Player, held: number, now = Date.now(), boost = false) {
  const dx = Number(!!(held & keys.KeyD)) - Number(!!(held & keys.KeyA));
  const dy = Number(!!(held & keys.KeyS)) - Number(!!(held & keys.KeyW));
  if (!dx && !dy) return false;
  const activate = boost && (p.refillAt ?? 0) <= now && !boosting(p, now);
  const multiplier = activate || boosting(p, now) ? 2.75 : 1;
  const step = speed * multiplier * tick / 1000 / Math.hypot(dx, dy);
  const x = Math.min(1, Math.max(0, p.x + dx * step / arenaWidth));
  const y = Math.min(1, Math.max(0, p.y + dy * step / arenaHeight));
  if (x === p.x && y === p.y) return false;
  if (activate) {
    p.burstUntil = now + burstTime;
    p.refillAt = now + rechargeTime;
  }
  p.heading = heading(p, { x, y });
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

export function contested(players: Player[]) {
  return players.some(p => p.team !== players[0].team);
}

export function start(players: Player[], now: number): Match {
  for (const p of players) {
    delete p.refillAt;
    delete p.burstUntil;
    delete p.shield;
    delete p.ready;
  }
  return !contested(players)
    ? { phase: "practice", ends: 0, score: [0, 0] }
    : { phase: "live", ends: now + roundTime, score: [0, 0] };
}

export function finish(match: Match, players: Player[], now: number) {
  match.phase = "over";
  match.ends = now + 6000;
  for (const p of players) {
    delete p.refillAt;
    delete p.burstUntil;
    delete p.shield;
  }
}

export function collisions(match: Match, players: Player[], previous: Map<Player, Point>, now: number) {
  const plays: Play[] = [];
  if (match.phase !== "live" || now >= match.ends) return plays;
  const contacts: { actor: Player; target: Player; at: number }[] = [];
  for (const [actor, from] of previous) {
    if ((actor.ready ?? 0) > now) continue;
    for (const target of players) {
      if (actor.team === target.team || (target.shield ?? 0) > now) continue;
      const at = impact(from, actor, target, previous.get(target));
      if (at !== Infinity) contacts.push({ actor, target, at });
    }
  }
  // Contacts from the old position no longer apply after a respawn.
  const relocated = new Set<Player>();
  contacts.sort((a, b) => a.at - b.at);
  for (const { actor, target } of contacts) {
    if (relocated.has(actor) || relocated.has(target) || (actor.ready ?? 0) > now) continue;
    plays.push({ actor: actor.id, target: target.id, hit: { x: target.x, y: target.y } });
    respawn(target, players, now);
    relocated.add(target);
    actor.ready = now + cooldown;
    match.score[actor.team] += 2;
    if (match.score[actor.team] >= goal) {
      finish(match, players, now);
      break;
    }
  }
  return plays;
}
