export const capacity = 100;
export const tick = 50;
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
  anchor?: Point; jailed?: number; shield?: number; ready?: number;
};
export type Match = { phase: "practice" | "live" | "over"; ends: number; score: [number, number] };
export type Play = { actor: string; caught: string[]; saved: string[] };
export type Update =
  | { type: "welcome"; id: string; players: Player[]; match: Match; now: number }
  | { type: "match"; players: Player[]; match: Match; now: number; play?: Play }
  | { type: "move"; players: Player[] }
  | { type: "leave"; id: string }
  | { type: "full" };

export function box(a: Point, b: Point) {
  const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
  const width = Math.abs(b.x - a.x), height = Math.abs(b.y - a.y);
  return {
    left, top, width, height,
    valid: width <= .3 && height <= .35 && width * height <= .065,
    contains: (p: Point) => p.x >= left && p.x <= Math.max(a.x, b.x) &&
      p.y >= top && p.y <= Math.max(a.y, b.y),
  };
}
