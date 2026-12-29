export const capacity = 100;
export const tick = 50;
export const keys = { KeyW: 1, KeyK: 1, KeyA: 2, KeyH: 2, KeyS: 4, KeyJ: 4, KeyD: 8, KeyL: 8 } as const;
export const speed = 120;
export const maxHp = 3;
export const tankRadius = 20;
export const burstTime = 200;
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
export const teamSize = 5;
export const cooldown = 600;
export const teams = ["Volt", "Ember"] as const;
export type Team = 0 | 1;
export type Point = { x: number; y: number };
export type Pack = Point & { kind: "medkit" | "shield" };
export type Player = Point & {
  id: string; name: string; hp: number; shield?: boolean; aim?: number; team: Team; spectating?: boolean;
  dodgeUntil?: number; dodgeReady?: number;
  burstUntil?: number; refillAt?: number; heading?: number; bot?: boolean; dead?: boolean; ready?: number;
};
export type Match = { phase: "live" | "over"; ends: number; alive: [number, number] };
export type Missile = Point & { id: number; actor: string; name: string; team: Team; angle: number };
export type Play = { actor: string; name: string; team: Team; target?: string; hit: Point; blocked?: boolean; hp?: number };
export type Update =
  | { type: "welcome"; id: string; players: Player[]; missiles: Missile[]; match: Match; now: number; packs: Pack[]; returns: number[] }
  | { type: "match"; players: Player[]; missiles: Missile[]; match: Match; now: number; packs: Pack[]; returns: number[]; plays?: Play[] }
  | { type: "move"; now: number; players: Player[]; missiles?: Missile[]; packs?: Pack[]; returns?: number[] }
  | { type: "leave"; id: string }
  | { type: "denied"; reason: string }
  | { type: "full" };

// Use one logical arena for all viewport sizes.
export const arenaWidth = 1280, arenaHeight = 800;
// Solid lane dividers in logical arena units.
export const walls = [284, 484].flatMap(y =>
  [352, 736].map(x => ({ x, y, width: 192, height: 32 })));

export function heading(from: Point, to: Point) {
  return Math.atan2((to.y - from.y) * arenaHeight, (to.x - from.x) * arenaWidth);
}
