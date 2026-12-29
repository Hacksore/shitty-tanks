export const capacity = 100;
export const tick = 50;
export const keys = { KeyW: 1, KeyA: 2, KeyS: 4, KeyD: 8 } as const;
export const speed = 240;
export const roomPattern = /^[a-z0-9_-]{1,32}$/;
export const roundTime = 90_000;
export const goal = 15;
export const jailTime = 6000;
export const cooldown = 1250;
export const teams = ["Volt", "Ember"] as const;
export type Team = 0 | 1;
export type Point = { x: number; y: number };
export type Player = Point & {
  id: string; windows: boolean; team: Team;
  heading?: number; jailed?: number; shield?: number; ready?: number;
};
export type Match = { phase: "practice" | "live" | "over"; ends: number; score: [number, number] };
export type Play = { actor: string; caught: string[]; saved: string[] };
export type Update =
  | { type: "welcome"; id: string; players: Player[]; match: Match; now: number }
  | { type: "match"; players: Player[]; match: Match; now: number; plays?: Play[] }
  | { type: "move"; players: Player[] }
  | { type: "leave"; id: string }
  | { type: "full" };

// Use one logical arena for all viewport sizes. The arrow points along its velocity.
export const arenaWidth = 1280, arenaHeight = 800;
export function heading(from: Point, to: Point) {
  return Math.atan2((to.y - from.y) * arenaHeight, (to.x - from.x) * arenaWidth);
}

// Sweep a 4x4 tip against a 16x16 body in relative space. Return the first
// contact within the tick, or Infinity when the two AABBs never overlap.
export function impact(from: Point, to: Player, target: Point, previousTarget = target) {
  const dx = (to.x - from.x) * arenaWidth, dy = (to.y - from.y) * arenaHeight;
  const length = Math.hypot(dx, dy);
  if (!length) return Infinity;
  const reach = to.windows ? 10.8 : 8.7;
  const x = (from.x - previousTarget.x) * arenaWidth;
  const y = (from.y - previousTarget.y) * arenaHeight;
  if (x * dx + y * dy >= 0) return Infinity;
  const vx = dx - (target.x - previousTarget.x) * arenaWidth;
  const vy = dy - (target.y - previousTarget.y) * arenaHeight;
  let enter = 0, exit = 1;
  function overlaps(offset: number, velocity: number) {
    if (!velocity) return Math.abs(offset) <= 10;
    const first = (-10 - offset) / velocity, last = (10 - offset) / velocity;
    enter = Math.max(enter, Math.min(first, last));
    exit = Math.min(exit, Math.max(first, last));
    return enter <= exit;
  }
  return overlaps(x + reach * dx / length, vx) && overlaps(y + reach * dy / length, vy)
    ? enter : Infinity;
}
