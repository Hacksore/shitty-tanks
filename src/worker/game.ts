import { box, cooldown, goal, jailTime, roundTime, type Match, type Player, type Play, type Team } from "../protocol.ts";

export function smallerTeam(players: Player[]): Team {
  return players.filter(p => p.team === 0).length > players.length / 2 ? 1 : 0;
}

export function start(players: Player[], now: number): Match {
  for (const p of players) {
    delete p.anchor;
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
    delete p.anchor;
    delete p.jailed;
    delete p.shield;
  }
}

export function capture(match: Match, players: Player[], actor: Player, now: number): Play | undefined {
  const origin = actor.anchor;
  delete actor.anchor;
  if (!origin || match.phase !== "live" || now >= match.ends ||
      (actor.jailed ?? 0) > now || (actor.ready ?? 0) > now) return;
  const area = box(origin, actor);
  if (!area.valid || !area.width || !area.height) return;
  actor.ready = now + cooldown;
  const play: Play = { actor: actor.id, caught: [], saved: [] };
  for (const p of players) {
    if (p === actor || !area.contains(p)) continue;
    if (p.team === actor.team) {
      if ((p.jailed ?? 0) <= now) continue;
      delete p.jailed;
      p.shield = now + 3000;
      play.saved.push(p.id);
    } else if ((p.shield ?? 0) <= now && (p.jailed ?? 0) <= now) {
      delete p.anchor;
      p.jailed = now + jailTime;
      p.shield = p.jailed + 3000;
      play.caught.push(p.id);
    }
  }
  match.score[actor.team] += play.caught.length * 2 + play.saved.length;
  if (match.score[actor.team] >= goal) finish(match, players, now);
  return play;
}
