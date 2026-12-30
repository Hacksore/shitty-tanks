export const capacity = 100;
export const tick = 50;
export const keys = { ArrowUp: 1, ArrowLeft: 2, ArrowDown: 4, ArrowRight: 8, KeyW: 1, KeyK: 1, KeyA: 2, KeyH: 2, KeyS: 4, KeyJ: 4, KeyD: 8, KeyL: 8 } as const;
export const speed = 132;
export const maxHp = 3;
export const tankRadius = 20;
export const burstTime = 200;
export const rechargeTime = 5000;
export const pickupTime = 8000;
export const heavyRespawn = 20_000;
export const blastRadius = 72;
export const pickups = [
  { x: .22, y: .28, kind: "boost" }, { x: .78, y: .28, kind: "boost" },
  { x: .5, y: .5, kind: "heavy" },
  { x: .22, y: .72, kind: "boost" }, { x: .78, y: .72, kind: "boost" },
] as const;
export function boosting(p: Player, now: number) {
  return (p.burstUntil ?? 0) > now;
}
export const roomPattern = /^[a-z0-9_-]{1,32}$/;
export const roundTime = 90_000;
export const teamSize = 5;
export const cooldown = 600;
export const magazineSize = 3;
export const reloadTime = 1800;
export const teams = ["Volt", "Ember"] as const;
export type Team = 0 | 1;
export type Point = { x: number; y: number };
export type Pack = Point & { kind: "medkit" | "shield" };
export type Player = Point & {
  id: string; name: string; hp: number; shield?: boolean; aim?: number; team: Team; spectating?: boolean;
  heavy?: boolean; ammo: number; reloadUntil?: number;
  burstUntil?: number; refillAt?: number; heading?: number; bot?: boolean; dead?: boolean; ready?: number;
};
export type PickupKind = Pack["kind"] | typeof pickups[number]["kind"];
export function canCollect(p: Player, kind: PickupKind, now: number) {
  if (p.dead || p.spectating) return false;
  if (kind === "heavy") return !p.heavy;
  if (kind === "shield") return !p.shield;
  if (kind === "medkit") return p.hp < maxHp;
  return (p.refillAt ?? 0) > now;
}

// The room can sleep while reloading. Both sides derive the refill from server time.
export function ammoAt(p: Player, now: number) {
  return p.reloadUntil !== undefined && now >= p.reloadUntil ? magazineSize : p.ammo;
}
export function canFire(p: Player, now: number) {
  return !p.dead && !p.spectating && (p.ready ?? 0) <= now && ammoAt(p, now) > 0;
}
export type CombatStats = { shots: number; hits: number; damage: number };
export type Result = Pick<Player, "id" | "name" | "team" | "bot"> & CombatStats & { frags: number };
export const botModes = ["active", "passive", "frozen"] as const;
export type BotMode = typeof botModes[number];
export type Match = {
  botsEnabled: boolean;
  botModes: [BotMode, BotMode];
  map: Battlefield; frags: Record<string, number>; stats: Record<string, CombatStats>; results?: Result[];
  phase: "live" | "over"; ends: number; alive: [number, number];
};
export type Missile = Point & { id: number; actor: string; name: string; team: Team; angle: number; heavy?: boolean; bounces?: number };
export type Play = { actor: string; name: string; team: Team; target?: string; hit: Point; angle: number; detonation?: boolean; reflected?: boolean; blocked?: boolean; hp?: number; teamWipe?: boolean };
export type Update =
  | { type: "welcome"; id: string; players: Player[]; missiles: Missile[]; match: Match; now: number; packs: Pack[]; returns: number[] }
  | { type: "match"; restarted?: boolean; players: Player[]; missiles: Missile[]; match: Match; now: number; packs: Pack[]; returns: number[]; plays?: Play[] }
  | { type: "move"; now: number; players: Player[]; missiles?: Missile[]; packs?: Pack[]; returns?: number[] }
  | { type: "leave"; id: string }
  | { type: "nameError"; reason: string }
  | { type: "denied"; reason: string }
  | { type: "full" };

// Use one logical arena for all viewport sizes.
export const arenaWidth = 1280, arenaHeight = 800;
export const maps = [
  { name: "Foundry", theme: "steel", pairs: 6 },
  { name: "Glacier Pass", theme: "ice", pairs: 5 },
  { name: "Sun Temple", theme: "sand", pairs: 7 },
  { name: "Neon Circuit", theme: "neon", pairs: 6 },
];
export type Block = Point & {
  width: number; height: number; kind: "crate" | "reinforced" | "stone" | "reflector" | "bastion"; hp: number | null;
};
export type Battlefield = { index: number; walls: Block[] };
export const durability = { crate: 3, reinforced: 5, stone: null, reflector: null, bastion: null };
export const spawnInset = 104;
export const spawnRows = [.5, .31, .69, .12, .88];

function expanded(blocks: Block[], padding: number) {
  return blocks.map(block => ({
    block,
    left: (block.x - padding) / arenaWidth, right: (block.x + block.width + padding) / arenaWidth,
    top: (block.y - padding) / arenaHeight, bottom: (block.y + block.height + padding) / arenaHeight,
  }));
}
type Bounds = ReturnType<typeof expanded>;
const cache = new WeakMap<Battlefield, { tankWalls: Bounds; missileWalls: Bounds }>();
export function geometry(map: Battlefield) {
  let bounds = cache.get(map);
  if (!bounds) {
    bounds = { tankWalls: expanded(map.walls, tankRadius), missileWalls: expanded(map.walls, 4) };
    cache.set(map, bounds);
  }
  return bounds;
}

export function obstruction(p: Point, dx: number, dy: number, bounds: Bounds) {
  let nearest;
  for (const wall of bounds) {
    if (wall.block.hp === 0) continue;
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

export function guideLength(p: Point, angle: number, map: Battlefield) {
  const dx = Math.cos(angle) / arenaWidth, dy = Math.sin(angle) / arenaHeight;
  const edge = Math.min(dx ? ((dx > 0 ? 1 : 0) - p.x) / dx : Infinity,
    dy ? ((dy > 0 ? 1 : 0) - p.y) / dy : Infinity);
  const hit = obstruction(p, dx * edge, dy * edge, geometry(map).missileWalls);
  return edge * (hit?.at ?? 1);
}

export function heading(from: Point, to: Point) {
  return Math.atan2((to.y - from.y) * arenaHeight, (to.x - from.x) * arenaWidth);
}

export type Draft = { id: string; text: string };
export type Snapshot = { first?: Draft; count: number };
export type Decision = "approved" | "rejected";
