import { sees, type Battlefield, type Match, type Player, type Point, type Team, type Update } from "../protocol.ts";

export function teamVision(team: Team, roster: Player[], map: Battlefield) {
  const scouts = roster.filter(p => p.team === team && !p.dead && !p.spectating);
  return (point: Point) => scouts.some(p => sees(p, point, map));
}

export function teamView(update: Update, team: Team | undefined, match: Match, roster: Player[]): Update {
  if (team === undefined || match.phase === "over" || !("players" in update)) return update;
  const visible = teamVision(team, roster, match.map);
  // A moving scout can reveal or lose a stationary opponent.
  const players = update.type === "move"
    ? [...update.players.filter(p => p.spectating || p.team === team), ...roster.filter(p => p.team !== team)]
    : update.players;
  const masked = players.map(p => {
    if (p.team === team || p.spectating || visible(p)) return p;
    const { id, name, team: side, bot, dead } = p;
    return { id, name, team: side, bot, dead, concealed: true, x: 0, y: 0, hp: 0, ammo: 0 };
  });
  const missiles = update.missiles?.filter(m => m.team === team || visible(m));
  if (update.type === "move") return { ...update, players: masked, missiles };
  const snapshot = { ...update, players: masked, missiles: missiles! };
  if (snapshot.type === "match" && snapshot.plays) {
    snapshot.plays = snapshot.plays.flatMap(play => {
      if (visible(play.hit) || roster.some(p => p.team === team && p.id === play.target)) return [play];
      // Keep the public elimination feed without disclosing the location.
      if (play.hp !== 0) return [];
      return [{ ...play, concealed: true, hit: { x: 0, y: 0 }, angle: 0 }];
    });
  }
  return snapshot;
}
