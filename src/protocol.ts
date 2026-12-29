export const capacity = 100;
export const tick = 50;
export const keys = { KeyW: 1, KeyK: 1, KeyA: 2, KeyH: 2, KeyS: 4, KeyJ: 4, KeyD: 8, KeyL: 8 } as const;
export const speed = 240;
export const cursorScale = 2.5;
export const burstTime = 200;
export const clashCooldown = 350;
export const dodgeTime = 180;
export const dodgeCooldown = 2500;
export type Dodge = "q" | "e";
export function dodging(p: Player, now: number) {
  return (p.dodgeUntil ?? 0) > now;
}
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
export const teamSize = 3;
export const cooldown = 1250;
export const teams = ["Volt", "Ember"] as const;
export type Team = 0 | 1;
export type Point = { x: number; y: number };
export type Player = Point & {
  id: string; name: string; windows: boolean; team: Team; spectating?: boolean;
  dodgeUntil?: number; dodgeReady?: number;
  burstUntil?: number; refillAt?: number; heading?: number; bot?: boolean; dead?: boolean; ready?: number; clashed?: boolean;
};
export type Match = { phase: "live" | "over"; ends: number; alive: [number, number] };
export type Play = { actor: string; target: string; hit: Point; clash?: boolean; duel?: boolean };
export type Update =
  | { type: "welcome"; id: string; players: Player[]; match: Match; now: number; returns: number[] }
  | { type: "match"; players: Player[]; match: Match; now: number; returns: number[]; plays?: Play[] }
  | { type: "move"; now: number; players: Player[]; returns?: number[] }
  | { type: "leave"; id: string }
  | { type: "denied"; reason: string }
  | { type: "full" };

// Use one logical arena for all viewport sizes. The arrow points along its velocity.
export const arenaWidth = 1280, arenaHeight = 800;
// Solid lane dividers in logical arena units.
export const walls = [284, 484].flatMap(y =>
  [352, 736].map(x => ({ x, y, width: 192, height: 32 })));

export function heading(from: Point, to: Point) {
  return Math.atan2((to.y - from.y) * arenaHeight, (to.x - from.x) * arenaWidth);
}

// Sweep the scaled tip against the scaled body in relative space. Return the first
// contact within the tick, or Infinity when the two AABBs never overlap.
export function impact(from: Point, to: Player, target: Point, previousTarget = target) {
  const dx = (to.x - from.x) * arenaWidth, dy = (to.y - from.y) * arenaHeight;
  const length = Math.hypot(dx, dy);
  if (!length) return Infinity;
  const reach = 10 * cursorScale; // Cosmetic cursor styles have equal reach.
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
