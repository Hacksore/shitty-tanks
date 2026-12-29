export const capacity = 100;
export const tick = 50;
export const keys = { ArrowUp: 1, ArrowLeft: 2, ArrowDown: 4, ArrowRight: 8, KeyW: 1, KeyK: 1, KeyA: 2, KeyH: 2, KeyS: 4, KeyJ: 4, KeyD: 8, KeyL: 8 } as const;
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
export const magazineSize = 3;
export const reloadTime = 2000;
export const teams = ["Volt", "Ember"] as const;
export type Team = 0 | 1;
export type Point = { x: number; y: number };
export type Pack = Point & { kind: "medkit" | "shield" };
export type Player = Point & {
  id: string; name: string; hp: number; shield?: boolean; aim?: number; team: Team; spectating?: boolean;
  ammo: number; reloadUntil?: number;
  dodgeUntil?: number; dodgeReady?: number;
  burstUntil?: number; refillAt?: number; heading?: number; bot?: boolean; dead?: boolean; ready?: number;
};
// The room can sleep while reloading. Both sides derive the refill from server time.
export function ammoAt(p: Player, now: number) {
  return p.reloadUntil !== undefined && now >= p.reloadUntil ? magazineSize : p.ammo;
}
export function canFire(p: Player, now: number) {
  return !p.dead && !p.spectating && !dodging(p, now) && (p.ready ?? 0) <= now && ammoAt(p, now) > 0;
}
export type CombatStats = { shots: number; hits: number; damage: number };
export type Result = Pick<Player, "id" | "name" | "team" | "bot"> & CombatStats & { frags: number };
export type Match = {
  map: number; frags: Record<string, number>; stats: Record<string, CombatStats>; results?: Result[];
  phase: "live" | "over"; ends: number; alive: [number, number];
};
export type Missile = Point & { id: number; actor: string; name: string; team: Team; angle: number };
export type Play = { actor: string; name: string; team: Team; target?: string; hit: Point; angle: number; blocked?: boolean; hp?: number };
export type Update =
  | { type: "welcome"; id: string; players: Player[]; missiles: Missile[]; match: Match; now: number; packs: Pack[]; returns: number[] }
  | { type: "match"; players: Player[]; missiles: Missile[]; match: Match; now: number; packs: Pack[]; returns: number[]; plays?: Play[] }
  | { type: "move"; now: number; players: Player[]; missiles?: Missile[]; packs?: Pack[]; returns?: number[] }
  | { type: "leave"; id: string }
  | { type: "nameError"; reason: string }
  | { type: "denied"; reason: string }
  | { type: "full" };

// Use one logical arena for all viewport sizes.
export const arenaWidth = 1280, arenaHeight = 800;
// Solid lane dividers in logical arena units.
export const walls = [284, 484].flatMap(y =>
  [352, 736].map(x => ({ x, y, width: 192, height: 32 })));

// Reflect cover across the centerline for equal approaches from both spawns.
function mirrored(...blocks: [number, number, number, number][]) {
  return blocks.flatMap(([x, y, width, height]) =>
    [x, arenaWidth - x - width].map(left => ({ x: left, y, width, height })));
}
const layouts = [
  { name: "Foundry", theme: "steel", walls },
  { name: "Glacier Pass", theme: "ice", walls: mirrored(
    [410, 106, 56, 192], [410, 502, 56, 192], [540, 364, 52, 72]) },
  { name: "Sun Temple", theme: "sand", walls: mirrored(
    [340, 352, 96, 96], [500, 138, 92, 92], [500, 570, 92, 92],
    [288, 72, 78, 44], [288, 684, 78, 44]) },
  { name: "Neon Circuit", theme: "neon", walls: [
    ...mirrored([342, 280, 156, 40], [342, 480, 156, 40], [268, 364, 40, 72]),
    { x: 618, y: 72, width: 44, height: 222 },
    { x: 618, y: 506, width: 44, height: 222 },
  ] },
];

const expanded = (blocks: typeof walls, padding: number) => blocks.map(w => ({
  left: (w.x - padding) / arenaWidth, right: (w.x + w.width + padding) / arenaWidth,
  top: (w.y - padding) / arenaHeight, bottom: (w.y + w.height + padding) / arenaHeight,
}));

export const maps = layouts.map(layout => ({
  ...layout, tankWalls: expanded(layout.walls, tankRadius), missileWalls: expanded(layout.walls, 4),
}));

export function obstruction(p: Point, dx: number, dy: number, bounds: typeof maps[number]["tankWalls"]) {
  let nearest;
  for (const wall of bounds) {
    const { left, right, top, bottom } = wall;
    if (!dx && (p.x <= left || p.x >= right)) continue;
    if (!dy && (p.y <= top || p.y >= bottom)) continue;
    const tx = dx ? ((dx > 0 ? left : right) - p.x) / dx : -Infinity;
    const ty = dy ? ((dy > 0 ? top : bottom) - p.y) / dy : -Infinity;
    const exitX = dx ? ((dx > 0 ? right : left) - p.x) / dx : Infinity;
    const exitY = dy ? ((dy > 0 ? bottom : top) - p.y) / dy : Infinity;
    const at = Math.max(tx, ty);
    if (at >= 0 && at < Math.min(1, exitX, exitY) && (!nearest || at < nearest.at)) {
      nearest = { wall, at, vertical: tx > ty };
    }
  }
  return nearest;
}

export function guideLength(p: Point, angle: number, map: number) {
  const dx = Math.cos(angle) / arenaWidth, dy = Math.sin(angle) / arenaHeight;
  const edge = Math.min(dx ? ((dx > 0 ? 1 : 0) - p.x) / dx : Infinity,
    dy ? ((dy > 0 ? 1 : 0) - p.y) / dy : Infinity);
  const hit = obstruction(p, dx * edge, dy * edge, maps[map].missileWalls);
  return edge * (hit?.at ?? 1);
}

export function heading(from: Point, to: Point) {
  return Math.atan2((to.y - from.y) * arenaHeight, (to.x - from.x) * arenaWidth);
}
