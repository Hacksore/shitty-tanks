import { boosting, burstTime, rechargeTime, pickups, pickupTime, arenaWidth, arenaHeight, heading, keys, speed, tick, impact, cooldown, roundTime, type Point, type Match, type Player, type Play, type Team } from "../protocol.ts";

export function advance(p: Player, held: number, now = Date.now(), boost = false) {
  if (p.dead || p.spectating) return false;
  const dx = Number(!!(held & keys.KeyD)) - Number(!!(held & keys.KeyA));
  const dy = Number(!!(held & keys.KeyS)) - Number(!!(held & keys.KeyW));
  return move(p, dx, dy, now, boost);
}

function move(p: Player, dx: number, dy: number, now: number, boost: boolean) {
  if (!dx && !dy) return false;
  const activate = boost && (p.refillAt ?? 0) <= now && !boosting(p, now);
  const multiplier = activate || boosting(p, now) ? 2.75 : 1;
  // Preserve the old average bot speed without randomly dropping movement ticks.
  const pace = p.bot ? speed * .73 : speed;
  const step = pace * multiplier * tick / 1000 / Math.hypot(dx, dy);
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

export function start(players: Player[], now: number): Match {
  const alive: [number, number] = [0, 0];
  for (const p of players) {
    if (p.spectating) continue;
    alive[p.team]++;
    delete p.refillAt;
    delete p.burstUntil;
    delete p.dead;
    delete p.ready;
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
  const turn = Math.atan2(dy, dx) + (retreat ? Math.PI :
    distance > 125 ? .72 * Math.sin(now / 600 + Number(bot.id.slice(1)) * 2) : 0);
  // Steer continuously instead of flipping between adjacent WASD directions.
  const facing = bot.heading ?? turn;
  const delta = Math.atan2(Math.sin(turn - facing), Math.cos(turn - facing));
  const angle = facing + Math.max(-.65, Math.min(.65, delta));
  const boost = !retreat && Math.abs(delta) < .35 && distance < 140 && Math.random() < .1;
  return move(bot, Math.cos(angle), Math.sin(angle), now, boost);
}

export function finish(match: Match, players: Player[], now: number) {
  match.phase = "over";
  match.ends = now + 6000;
  for (const p of players) {
    delete p.refillAt;
    delete p.burstUntil;
  }
}

export function collisions(match: Match, players: Player[], previous: Map<Player, Point>, now: number) {
  const plays: Play[] = [];
  if (match.phase !== "live" || now >= match.ends) return plays;
  const contacts: { actor: Player; target: Player; at: number }[] = [];
  for (const [actor, from] of previous) {
    if (actor.dead || actor.spectating || (actor.ready ?? 0) > now) continue;
    for (const target of players) {
      if (actor.team === target.team || target.dead || target.spectating) continue;
      const at = impact(from, actor, target, previous.get(target));
      if (at !== Infinity) contacts.push({ actor, target, at });
    }
  }
  // Resolve earlier impacts first. Break exact ties without favoring a team.
  contacts.sort((a, b) => a.at - b.at);
  for (let i = 0; i < contacts.length; i++) {
    let end = i + 1;
    while (end < contacts.length && contacts[end].at === contacts[i].at) end++;
    const pick = i + Math.floor(Math.random() * (end - i));
    [contacts[i], contacts[pick]] = [contacts[pick], contacts[i]];
    const { actor, target } = contacts[i];
    if (actor.dead || target.dead || (actor.ready ?? 0) > now) continue;
    plays.push({ actor: actor.id, target: target.id, hit: { x: target.x, y: target.y } });
    target.dead = true;
    actor.ready = now + cooldown;
    if (--match.alive[target.team] === 0) {
      finish(match, players, now);
      break;
    }
  }
  return plays;
}
