import { arenaWidth, arenaHeight, heading, keys, speed, tick, impact, cooldown, goal, jailTime, roundTime, type Point, type Match, type Player, type Play, type Team } from "../protocol.ts";

export function advance(p: Player, held: number) {
  const dx = Number(!!(held & keys.KeyD)) - Number(!!(held & keys.KeyA));
  const dy = Number(!!(held & keys.KeyS)) - Number(!!(held & keys.KeyW));
  if (!dx && !dy) return false;
  const step = speed * tick / 1000 / Math.hypot(dx, dy);
  const x = Math.min(1, Math.max(0, p.x + dx * step / arenaWidth));
  const y = Math.min(1, Math.max(0, p.y + dy * step / arenaHeight));
  if (x === p.x && y === p.y) return false;
  p.heading = heading(p, { x, y });
  p.x = x;
  p.y = y;
  return true;
}

export function smallerTeam(players: Player[]): Team {
  return players.filter(p => p.team === 0).length > players.length / 2 ? 1 : 0;
}

export function start(players: Player[], now: number): Match {
  for (const p of players) {
    delete p.jailed;
    delete p.shield;
    delete p.ready;
  }
  return players.length < 2
    ? { phase: "practice", ends: 0, score: [0, 0] }
    : { phase: "live", ends: now + roundTime, score: [0, 0] };
}

export function finish(match: Match, players: Player[], now: number) {
  match.phase = "over";
  match.ends = now + 6000;
  for (const p of players) {
    delete p.jailed;
    delete p.shield;
  }
}

export function collisions(match: Match, players: Player[], previous: Map<Player, Point>, now: number) {
  const plays: Play[] = [];
  if (match.phase !== "live" || now >= match.ends) return plays;
  const contacts: { actor: Player; target: Player; at: number }[] = [];
  for (const [actor, from] of previous) {
    if ((actor.ready ?? 0) > now || (actor.jailed ?? 0) > now) continue;
    for (const target of players) {
      if (target === actor) continue;
      const ally = actor.team === target.team;
      if (ally !== ((target.jailed ?? 0) > now) || (!ally && (target.shield ?? 0) > now)) continue;
      const at = impact(from, actor, target, previous.get(target));
      if (at !== Infinity) contacts.push({ actor, target, at });
    }
  }
  // Resolve the earliest hit first so a jailed cursor cannot counterattack.
  contacts.sort((a, b) => a.at - b.at);
  for (const { actor, target } of contacts) {
    if ((actor.jailed ?? 0) > now || (actor.ready ?? 0) > now) continue;
    const rescue = actor.team === target.team;
    if (rescue) {
      if ((target.jailed ?? 0) <= now) continue;
      delete target.jailed;
      target.shield = now + 3000;
    } else {
      if ((target.shield ?? 0) > now || (target.jailed ?? 0) > now) continue;
      target.jailed = now + jailTime;
      target.shield = target.jailed + 3000;
    }
    actor.ready = now + cooldown;
    plays.push({ actor: actor.id, caught: rescue ? [] : [target.id], saved: rescue ? [target.id] : [] });
    match.score[actor.team] += rescue ? 1 : 2;
    if (match.score[actor.team] >= goal) {
      finish(match, players, now);
      break;
    }
  }
  return plays;
}
