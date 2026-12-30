export const capacity = 100;
export const tick = 50;
export const keys = { ArrowUp: 1, ArrowLeft: 2, ArrowDown: 4, ArrowRight: 8, KeyW: 1, KeyK: 1, KeyA: 2, KeyH: 2, KeyS: 4, KeyJ: 4, KeyD: 8, KeyL: 8 } as const;
export const speed = 132;
export const maxHp = 3;
export const respawnTime = 5000;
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
  concealed?: boolean; heavy?: boolean; ammo: number; reloadUntil?: number;
  burstUntil?: number; refillAt?: number; heading?: number; bot?: boolean; dead?: boolean; respawnAt?: number; ready?: number;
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
  phase: "live" | "over"; startedAt: number; restartAt?: number; alive: [number, number];
};
export type Missile = Point & { id: number; actor: string; name: string; team: Team; angle: number; heavy?: boolean; bounces?: number };
export type Play = { actor: string; name: string; team: Team; target?: string; hit: Point; angle: number; concealed?: boolean; detonation?: boolean; reflected?: boolean; blocked?: boolean; hp?: number; teamWipe?: boolean };
export type Update =
  | { type: "welcome"; id: string; players: Player[]; missiles: Missile[]; match: Match; now: number; packs: Pack[]; returns: number[] }
  | { type: "match"; restarted?: boolean; players: Player[]; missiles: Missile[]; match: Match; now: number; packs: Pack[]; returns: number[]; plays?: Play[] }
  | { type: "move"; now: number; players: Player[]; missiles?: Missile[]; packs?: Pack[]; returns?: number[] }
  | { type: "leave"; id: string }
  | { type: "nameError"; reason: string }
  | { type: "denied"; reason: string }
  | { type: "full" };

// Use one logical arena for all viewport sizes.
export const arenaWidth = 1920, arenaHeight = 1280;
// The six water cutouts leave exactly twice the original 1280 × 800 deck area.
export const cornerWidth = 320, cornerDepth = 200, bayWidth = 480, bayDepth = 160;
export const gateLanes = [
  { y: 320, name: "North", opensAt: 30_000 },
  { y: 960, name: "South", opensAt: 60_000 },
];
export const maps = [
  { name: "Foundry", theme: "steel" },
  { name: "Glacier Pass", theme: "ice" },
  { name: "Sun Temple", theme: "sand" },
  { name: "Neon Circuit", theme: "neon" },
];
export type Block = Point & {
  width: number; height: number; team?: Team; kind: "nexus" | "divider" | "crate" | "reinforced" | "stone" | "reflector" | "bastion" | "edge" | "gate"; hp: number | null;
};
export type Battlefield = { index: number; walls: Block[] };
export const durability = { nexus: 6, divider: null, crate: 3, reinforced: 5, stone: null, reflector: null, bastion: null, edge: null, gate: 4 };
export const spawnInset = 104;
export const spawnRows = [.5, .375, .625, .25, .75];

export function nexus(map: Battlefield, team: Team) {
  return map.walls.find(w => w.kind === "nexus" && w.team === team);
}

export function nexusWinner(map: Battlefield): Team | undefined {
  const voltDown = nexus(map, 0)?.hp === 0;
  const emberDown = nexus(map, 1)?.hp === 0;
  return voltDown === emberDown ? undefined : voltDown ? 1 : 0;
}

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

export const visionRadius = 520;

export function sees(origin: Point, target: Point, map: Battlefield) {
  const dx = target.x - origin.x, dy = target.y - origin.y;
  return (dx * arenaWidth) ** 2 + (dy * arenaHeight) ** 2 <= visionRadius ** 2 &&
    !obstruction(origin, dx, dy, geometry(map).missileWalls);
}

function guideSegment(p: Point, angle: number, map: Battlefield) {
  const dx = Math.cos(angle) / arenaWidth, dy = Math.sin(angle) / arenaHeight;
  const edge = Math.min(dx ? ((dx > 0 ? 1 : 0) - p.x) / dx : Infinity,
    dy ? ((dy > 0 ? 1 : 0) - p.y) / dy : Infinity);
  const hit = obstruction(p, dx * edge, dy * edge, geometry(map).missileWalls);
  const length = edge * (hit?.at ?? 1);
  return { length, hit, end: { x: p.x + dx * length, y: p.y + dy * length } };
}

export function guideLength(p: Point, angle: number, map: Battlefield) {
  return guideSegment(p, angle, map).length;
}

export function aimPath(p: Point, angle: number, map: Battlefield) {
  const { length, hit, end } = guideSegment(p, angle, map);
  if (hit?.wall.block.kind !== "reflector") return { length };
  const reflected = hit.vertical ? Math.PI - angle : -angle;
  return { length, bounce: { angle: reflected, length: guideLength(end, reflected, map) } };
}

export function heading(from: Point, to: Point) {
  return Math.atan2((to.y - from.y) * arenaHeight, (to.x - from.x) * arenaWidth);
}

export type Draft = { id: string; text: string };
export type Snapshot = { first?: Draft; count: number; log?: PromptLog };
export type Decision = "approved" | "rejected";
export type Removal = Decision | "deleted";
export type PromptRecord = {
  id?: string; number: number; text: string; status: Decision | "pending"; submittedAt: number; decidedAt: number | null;
};
export type PromptLog = { entries: PromptRecord[]; more: boolean };
