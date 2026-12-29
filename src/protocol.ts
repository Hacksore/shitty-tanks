export const capacity = 100;
export const tick = 50;
export const keys = { KeyW: 1, KeyK: 1, KeyA: 2, KeyH: 2, KeyS: 4, KeyJ: 4, KeyD: 8, KeyL: 8 } as const;
export const speed = 240;
export const cursorScale = 2.5;
export const burstTime = 200;
export const rechargeTime = 5000;
export const pickupTime = 8000;
export const pickups = [
  { x: .22, y: .28 }, { x: .78, y: .28 }, { x: .5, y: .5 },
  { x: .22, y: .72 }, { x: .78, y: .72 },
];
export function boosting(p: Player, now: number) {
  return (p.burstUntil ?? 0) > now;
}
export const roomPattern = /^[a-z0-9_-]{1,32}$/;
export const roundTime = 90_000;
export const goal = 16;
export const shieldTime = 3000;
export const cooldown = 1250;
export const teams = ["Volt", "Ember"] as const;
export type Team = 0 | 1;
export type Point = { x: number; y: number };
export type Player = Point & {
  id: string; name: string; windows: boolean; team: Team; spectating?: boolean;
  burstUntil?: number; refillAt?: number; heading?: number; shield?: number; ready?: number;
};
export type Match = { phase: "practice" | "live" | "over"; ends: number; score: [number, number] };
export type Play = { actor: string; target: string; hit: Point };
export type Update =
  | { type: "welcome"; id: string; players: Player[]; match: Match; now: number; returns: number[] }
  | { type: "match"; players: Player[]; match: Match; now: number; returns: number[]; plays?: Play[] }
  | { type: "move"; players: Player[]; returns?: number[] }
  | { type: "leave"; id: string }
  | { type: "full" };

// Use one logical arena for all viewport sizes. The arrow points along its velocity.
export const arenaWidth = 1280, arenaHeight = 800;
export function respawn(player: Player, roster: Player[], now: number) {
  // Pick the open spot with the most clearance, including from the impact site.
  let clearance = -1;
  let spawn: Point = player;
  for (let i = 0; i < 24; i++) {
    const x = .1 + .8 * Math.random(), y = .16 + .68 * Math.random();
    let nearest = Infinity;
    for (const p of roster) {
      nearest = Math.min(nearest, ((x - p.x) * arenaWidth) ** 2 + ((y - p.y) * arenaHeight) ** 2);
    }
    if (nearest > clearance) {
      spawn = { x, y };
      clearance = nearest;
    }
  }
  player.x = spawn.x;
  player.y = spawn.y;
  player.shield = now + shieldTime;
  delete player.burstUntil;
  delete player.refillAt;
  delete player.heading;
  delete player.ready;
}

export function heading(from: Point, to: Point) {
  return Math.atan2((to.y - from.y) * arenaHeight, (to.x - from.x) * arenaWidth);
}

// Sweep the scaled tip against the scaled body in relative space. Return the first
// contact within the tick, or Infinity when the two AABBs never overlap.
export function impact(from: Point, to: Player, target: Point, previousTarget = target) {
  const dx = (to.x - from.x) * arenaWidth, dy = (to.y - from.y) * arenaHeight;
  const length = Math.hypot(dx, dy);
  if (!length) return Infinity;
  const reach = (to.windows ? 10.8 : 8.7) * cursorScale;
  const extent = (2 + 8) * cursorScale; // Combined tip and body half-widths.
  const x = (from.x - previousTarget.x) * arenaWidth;
  const y = (from.y - previousTarget.y) * arenaHeight;
  if (x * dx + y * dy >= 0) return Infinity;
  const vx = dx - (target.x - previousTarget.x) * arenaWidth;
  const vy = dy - (target.y - previousTarget.y) * arenaHeight;
  let enter = 0, exit = 1;
  function overlaps(offset: number, velocity: number) {
    if (!velocity) return Math.abs(offset) <= extent;
    const first = (-extent - offset) / velocity, last = (extent - offset) / velocity;
    enter = Math.max(enter, Math.min(first, last));
    exit = Math.min(exit, Math.max(first, last));
    return enter <= exit;
  }
  return overlaps(x + reach * dx / length, vx) && overlaps(y + reach * dy / length, vy)
    ? enter : Infinity;
}
