import { teamVision } from "./vision.ts";
import { nextWaypoint } from "./pathfinding.ts";
import { nexus, teamSize, visionRadius, respawnTime, cornerWidth, cornerDepth, bayDepth, bayWidth, gateLanes, blastRadius, heavyRespawn, canCollect, geometry, spawnInset, spawnRows, durability, type Battlefield, type Block, ammoAt, canFire, magazineSize, reloadTime, obstruction, maxHp, tankRadius, type Missile, type Pack, boosting, burstTime, rechargeTime, pickups, pickupTime, arenaWidth, arenaHeight, heading, keys, speed, tick, cooldown, type Point, type Match, type Player, type Play, type Team } from "../protocol.ts";

const empty: Battlefield = { index: 0, walls: [] };

// Generate one half and reflect it so both teams have equal access to cover.
export function generateMap(index: number, random = Math.random): Battlefield {
  const walls: Block[] = [];
  // Each starting tank has permanent cover and space to drive out on either side.
  for (const row of spawnRows) {
    const wall: Block = { kind: "bastion", hp: null, x: spawnInset + 26,
      y: row * arenaHeight - 44, width: 48, height: 88 };
    walls.push(wall, { ...wall, x: arenaWidth - wall.x - wall.width });
  }
  for (const bottom of [false, true]) {
    const y = bottom ? arenaHeight - cornerDepth : 0;
    for (const x of [0, arenaWidth - cornerWidth]) {
      walls.push({ kind: "edge", hp: null, x, y, width: cornerWidth, height: cornerDepth });
    }
    walls.push({ kind: "edge", hp: null, x: (arenaWidth - bayWidth) / 2,
      y: bottom ? arenaHeight - bayDepth : 0, width: bayWidth, height: bayDepth });
  }
  for (const lane of gateLanes) {
    for (const x of [676, arenaWidth - 676 - 72]) {
      walls.push({ kind: "gate", hp: durability.gate, x, y: lane.y - 64, width: 72, height: 128 });
    }
  }
  // Two uninterrupted approaches, joined only at the bases and rocket plaza.
  for (const team of [0, 1] as const) {
    const mirror = (x: number, width: number) => team ? arenaWidth - x - width : x;
    walls.push({ kind: "nexus", team, hp: durability.nexus, x: mirror(256, 96), y: 592, width: 96, height: 96 });
    walls.push({ kind: "divider", hp: null, x: mirror(512, 288), y: 450, width: 288, height: 380 });
  }
  // Vary the shoulders without blocking either lane or the turn into a base.
  const cover = ["reflector", "stone", "crate", "reinforced"] as const;
  for (const [i, [x, y]] of [[400, 76], [554, 76], [400, 1140], [554, 1140], [256, 390], [256, 826]].entries()) {
    const kind = i < 4 ? cover[(i + index) % cover.length] : "crate";
    const block = { kind, hp: durability[kind], x: x + Math.floor(random() * 22),
      y: y + Math.floor(random() * 16), width: 64, height: 64 };
    walls.push(block, { ...block, x: arenaWidth - block.x - block.width });
  }
  return { index, walls };
}

// Lane gates share a release. Opening one never adds obstacles under a tank.
export function openLane(map: Battlefield, y: number) {
  for (const wall of map.walls) {
    if (wall.kind === "gate" && wall.y + wall.height / 2 === y) wall.hp = 0;
  }
}

export function nextGate(map: Battlefield) {
  return gateLanes.find(lane => map.walls.some(w => w.kind === "gate" && w.hp && w.y + w.height / 2 === lane.y));
}

export function advance(p: Player, held: number, now = Date.now(), boost = false, map: Battlefield = empty, roster: Player[] = []) {
  if (p.dead || p.spectating) return false;
  const dx = Number(!!(held & keys.KeyD)) - Number(!!(held & keys.KeyA));
  const dy = Number(!!(held & keys.KeyS)) - Number(!!(held & keys.KeyW));
  return move(p, dx, dy, now, boost, map, roster);
}

function clamp(n: number, size: number) {
  return Math.min(1 - tankRadius / size, Math.max(tankRadius / size, n));
}

// Time of first contact with a circle, in arena units over one movement segment.
function circleHit(x: number, y: number, vx: number, vy: number, radius: number) {
  const c = x*x + y*y - radius*radius;
  if (c <= 0) return 0;
  const a = vx*vx + vy*vy, b = x*vx + y*vy;
  const disc = b*b - a*c;
  return b < 0 && disc >= 0 ? c / (-b + Math.sqrt(disc)) : Infinity;
}

// Sweep to the nearest wall or hull, then slide along its tangent. Recheck
// the slide against everything, stopping safely if wedged in a crowd.
function travel(p: Player, dx: number, dy: number, map: Battlefield, roster: Player[]) {
  const pos = { x: p.x, y: p.y };
  const walls = geometry(map).tankWalls;
  for (let pass = 0; pass < 4; pass++) {
    const x = clamp(pos.x + dx / arenaWidth, arenaWidth);
    const y = clamp(pos.y + dy / arenaHeight, arenaHeight);
    dx = (x - pos.x) * arenaWidth;
    dy = (y - pos.y) * arenaHeight;
    if (Math.abs(dx) + Math.abs(dy) < 1e-8) break;
    const wall = obstruction(pos, x - pos.x, y - pos.y, walls);
    let at = wall?.at ?? 1;
    let tank: Player | undefined;
    for (const other of roster) {
      if (other === p || other.dead || other.spectating) continue;
      const rx = (pos.x - other.x) * arenaWidth, ry = (pos.y - other.y) * arenaHeight;
      // Touching tanks must still be able to separate or travel tangentially.
      if (rx * dx + ry * dy >= -1e-8) continue;
      const hit = circleHit(rx, ry, dx, dy, 2 * tankRadius);
      if (hit < at) { at = hit; tank = other; }
    }
    if (at === 1) return { x, y };
    pos.x += (x - pos.x) * at;
    pos.y += (y - pos.y) * at;
    if (tank) {
      const nx = (pos.x - tank.x) * arenaWidth, ny = (pos.y - tank.y) * arenaHeight;
      const inward = (dx * nx + dy * ny) / (nx * nx + ny * ny);
      dx -= inward * nx;
      dy -= inward * ny;
    } else if (wall?.vertical) {
      pos.x = dx > 0 ? wall.wall.left : wall.wall.right;
      dx = 0;
    } else if (wall) {
      pos.y = dy > 0 ? wall.wall.top : wall.wall.bottom;
      dy = 0;
    }
    dx *= 1 - at;
    dy *= 1 - at;
  }
  return pos;
}

function move(p: Player, dx: number, dy: number, now: number, boost: boolean, map: Battlefield, roster: Player[], limit = Infinity) {
  // A charge commits to its direction, giving opponents a chance to sidestep.
  if (boosting(p, now) && p.heading !== undefined) {
    dx = Math.cos(p.heading);
    dy = Math.sin(p.heading);
  }
  if (!dx && !dy) return false;
  const activate = boost && (p.refillAt ?? 0) <= now && !boosting(p, now);
  const multiplier = activate || boosting(p, now) ? 2.75 : 1;
  // Preserve the old average bot speed without randomly dropping movement ticks.
  const pace = p.bot ? speed * .73 : speed;
  const step = Math.min(limit, pace * multiplier * tick / 1000) / Math.hypot(dx, dy);
  const vx = dx * step, vy = dy * step;
  let { x, y } = travel(p, vx, vy, map, roster);
  // A* routes around static cover. If traffic blocks that route, try a
  // sidestep, preferring the same side for bots meeting head-on.
  if (p.bot && !boosting(p, now) && Math.hypot((x - p.x) * arenaWidth, (y - p.y) * arenaHeight) < 1) {
    for (const [sx, sy] of [[-vy, vx], [vy, -vx], [-vx, -vy]]) {
      const next = travel(p, sx, sy, map, roster);
      if (Math.hypot((next.x - p.x) * arenaWidth, (next.y - p.y) * arenaHeight) < 1) continue;
      ({ x, y } = next);
      break;
    }
  }
  if (x === p.x && y === p.y) return false;
  if (activate) {
    p.burstUntil = now + burstTime;
    p.refillAt = now + rechargeTime;
  }
  if (activate) p.heading = Math.atan2(dy, dx);
  else if (!boosting(p, now)) p.heading = heading(p, { x, y });
  p.x = x;
  p.y = y;
  return true;
}

// Check the entire movement segment so a burst cannot skip over a pickup.
function crosses(p: Point, from: Point, pickup: Point) {
  const dx = (p.x - from.x) * arenaWidth, dy = (p.y - from.y) * arenaHeight;
  const length2 = dx * dx + dy * dy;
  const x = (pickup.x - from.x) * arenaWidth, y = (pickup.y - from.y) * arenaHeight;
  const t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / length2)) : 0;
  return Math.hypot(x - t * dx, y - t * dy) <= 22;
}

export class PowerUps {
  active: Pack[] = [];
  private due: { kind: Pack["kind"]; at: number }[] = [
    { kind: "medkit", at: 0 }, { kind: "medkit", at: 0 },
    { kind: "shield", at: 0 }, { kind: "shield", at: 0 },
  ];

  get waiting() { return this.due.length > 0; }

  spawn(players: Player[], now: number, map: Battlefield = empty) {
    const before = this.active.length;
    const occupied = [...pickups, ...players.filter(p => !p.dead && !p.spectating), ...this.active];
    for (let attempt = 0; attempt < 120; attempt++) {
      const index = this.due.findIndex(item => item.at <= now);
      if (index < 0) break;
      const x = 64 + Math.random() * (arenaWidth - 128);
      const y = 64 + Math.random() * (arenaHeight - 128);
      if (map.walls.some(w => w.hp !== 0 && x >= w.x - 48 && x <= w.x + w.width + 48 &&
          y >= w.y - 48 && y <= w.y + w.height + 48)) continue;
      if (occupied.some(p => Math.hypot(x - p.x * arenaWidth, y - p.y * arenaHeight) < 96)) continue;
      const pack = { kind: this.due[index].kind, x: x / arenaWidth, y: y / arenaHeight };
      this.active.push(pack);
      occupied.push(pack);
      this.due.splice(index, 1);
    }
    return this.active.length !== before;
  }

  collect(p: Player, from: Point, now: number) {
    const index = this.active.findIndex(pack => canCollect(p, pack.kind, now) && crosses(p, from, pack));
    if (index < 0) return false;
    const [{ kind }] = this.active.splice(index, 1);
    if (kind === "shield") p.shield = true;
    else p.hp++;
    this.due.push({ kind, at: now + 8000 + Math.random() * 6000 });
    return true;
  }
}

export function collect(p: Player, from: Point, returns: number[], now: number) {
  for (const [i, pickup] of pickups.entries()) {
    if (returns[i] > now || !canCollect(p, pickup.kind, now) || !crosses(p, from, pickup)) continue;
    if (pickup.kind === "heavy") {
      p.heavy = true;
      returns[i] = now + heavyRespawn;
    } else {
      delete p.refillAt;
      returns[i] = now + pickupTime;
    }
    return true;
  }
  return false;
}

export function smallerTeam(players: Player[]): Team {
  return players.filter(p => p.team === 0).length > players.length / 2 ? 1 : 0;
}

function refillTank(p: Player) {
  delete p.refillAt;
  delete p.burstUntil;
  delete p.dead;
  delete p.respawnAt;
  delete p.heavy;
  delete p.ready;
  delete p.shield;
  delete p.reloadUntil;
  p.ammo = magazineSize;
  p.hp = maxHp;
  p.aim = p.heading;
}

export function respawn(match: Match, roster: Player[], now: number) {
  let changed = false;
  for (const p of roster) {
    if (!p.dead || p.spectating || !p.respawnAt || now < p.respawnAt) continue;
    // A blocked spawn stays queued until a pad is clear.
    const x = (p.team ? arenaWidth - spawnInset : spawnInset) / arenaWidth;
    const rows = [...spawnRows].sort((a, b) => Math.abs(a - p.y) - Math.abs(b - p.y));
    const y = rows.find(row => !roster.some(q => !q.dead && !q.spectating &&
      Math.hypot((x - q.x) * arenaWidth, (row - q.y) * arenaHeight) < tankRadius * 2));
    if (y === undefined) continue;
    p.x = x;
    p.y = y;
    p.heading = p.team ? Math.PI : 0;
    refillTank(p);
    match.alive[p.team]++;
    changed = true;
  }
  return changed;
}

export function start(players: Player[], now: number, map: Battlefield = empty): Match {
  const alive: [number, number] = [0, 0];
  for (const p of players) {
    if (p.spectating) continue;
    alive[p.team]++;
    refillTank(p);
  }
  return { map, botsEnabled: true, botModes: ["active", "active"], frags: {}, stats: {}, phase: "live", startedAt: now, alive };
}

// Fixed approach points keep the A* route cache stable across ticks.
const approach = [{ x: 1 - 408 / arenaWidth, y: .5 }, { x: 408 / arenaWidth, y: .5 }];

const flanks = [0, 1].map(team => [228, arenaHeight - 228].map(y =>
  [620, 1500].map(x => ({
    x: (team ? arenaWidth - x : x) / arenaWidth, y: y / arenaHeight,
  }))));

const nexusTargets = [[0, 0], [-.4, -.4], [.4, -.4], [-.4, .4], [.4, .4]] as const;

export function advanceBot(bot: Player, roster: Player[], now: number, map: Battlefield = empty, startedAt = 0) {
  if (bot.dead || bot.spectating) return false;
  const rivals = roster.filter(p => p.team !== bot.team && !p.dead && !p.spectating);
  const range = (p: Point) => Math.hypot((p.x - bot.x) * arenaWidth, (p.y - bot.y) * arenaHeight);
  rivals.sort((a, b) => range(a) - range(b));
  const visible = teamVision(bot.team, roster, map);
  const spotted = rivals.filter(visible);
  // Navigate toward contact, but only aim and fire at targets the team sees.
  delete bot.aim;
  const objective = nexus(map, bot.team ? 0 : 1);
  if (objective) {
    const bounds = geometry(map).missileWalls;
    const core = { x: (objective.x + objective.width / 2) / arenaWidth,
      y: (objective.y + objective.height / 2) / arenaHeight };
    if (range(core) <= visionRadius) {
      // Try the exposed sides if a defender or the corner of a wall shields the center.
      for (const [u, v] of nexusTargets) {
        const point = { x: core.x + u * objective.width / arenaWidth,
          y: core.y + v * objective.height / arenaHeight };
        const dx = point.x - bot.x, dy = point.y - bot.y;
        const hit = obstruction(bot, dx, dy, bounds);
        if (hit?.wall.block !== objective) continue;
        if (spotted.some(p => circleHit((bot.x - p.x) * arenaWidth, (bot.y - p.y) * arenaHeight,
          dx * arenaWidth, dy * arenaHeight, tankRadius + 4) < hit.at)) continue;
        bot.aim = heading(bot, point);
        return false;
      }
    }
    // Keep the hull pushing down the lane while the turret engages defenders.
    const rival = spotted.find(p => range(p) <= 380 &&
      !obstruction(bot, p.x - bot.x, p.y - bot.y, bounds));
    if (rival) bot.aim = heading(bot, rival);
    // Rotate the flanking role and lane after the first gate opens. The runner
    // fires on the move instead of circling defenders and stalling the push.
    const wave = Math.floor((now - startedAt - gateLanes[0].opensAt) / 20_000);
    const flanking = wave >= 0 && (Number(bot.id.slice(1)) + wave) % teamSize === 0;
    if (!flanking && rival && range(rival) < 280) {
      return duel(bot, rival, now, map, roster, range(rival));
    }
    const flank = flanking && flanks[bot.team][(wave + bot.team + startedAt) % 2].find(p =>
      (p.x - bot.x) * (bot.team ? -1 : 1) * arenaWidth > 12);
    const waypoint = nextWaypoint(map, bot, flank || approach[bot.team]);
    if (!waypoint) return false;
    return move(bot, (waypoint.x - bot.x) * arenaWidth, (waypoint.y - bot.y) * arenaHeight,
      now, false, map, roster, range(waypoint));
  }
  let target: Player | undefined;
  for (const rival of spotted.length ? spotted : rivals) {
    const waypoint = nextWaypoint(map, bot, rival);
    if (!waypoint) continue;
    if (spotted.length) bot.aim = heading(bot, rival);
    if (waypoint !== rival) {
      // Follow verified segments exactly, without overshooting short corner turns.
      return move(bot, (waypoint.x - bot.x) * arenaWidth, (waypoint.y - bot.y) * arenaHeight,
        now, false, map, roster, range(waypoint));
    }
    target = rival;
    break;
  }
  if (!target) return false;
  return duel(bot, target, now, map, roster, range(target));
}

function duel(bot: Player, target: Player, now: number, map: Battlefield, roster: Player[], distance: number) {
  const retreat = distance < 135;
  // Stagger changes of direction so defenders don't all circle the same way.
  const strafe = Math.sin(now / 900 + Number(bot.id.slice(1)) * 2);
  const turn = heading(bot, target) + (retreat ? Math.PI :
    distance < 340 ? 1.35 * Math.sign(strafe) : .72 * strafe);
  // Steer continuously instead of flipping between adjacent WASD directions.
  const facing = bot.heading ?? turn;
  const delta = Math.atan2(Math.sin(turn - facing), Math.cos(turn - facing));
  let angle = facing + Math.max(-.65, Math.min(.65, delta));
  if (!retreat && obstruction(bot, 48 * Math.cos(angle) / arenaWidth, 48 * Math.sin(angle) / arenaHeight, geometry(map).tankWalls)) {
    angle = heading(bot, target);
  }
  return move(bot, Math.cos(angle), Math.sin(angle), now, false, map, roster);
}

export function statsFor(match: Match, id: string) {
  return match.stats[id] ??= { shots: 0, hits: 0, damage: 0 };
}

function finish(match: Match, players: Player[], now: number) {
  match.phase = "over";
  // Freeze the final lineup before seats can change during intermission.
  match.results = players.filter(p => !p.spectating).map(({ id, name, team, bot }) => ({
    id, name, team, bot, frags: match.frags[id] ?? 0, ...statsFor(match, id),
  })).sort((a, b) => b.frags - a.frags || b.damage - a.damage || a.name.localeCompare(b.name));
  match.restartAt = now + 6000;
  for (const p of players) {
    delete p.refillAt;
    delete p.burstUntil;
  }
}

export function reload(p: Player, now: number) {
  const remaining = ammoAt(p, now);
  if (p.dead || p.spectating || !remaining || remaining === magazineSize) return false;
  p.ammo = 0;
  p.reloadUntil = now + reloadTime;
  return true;
}

export function fire(p: Player, id: number, now: number): Missile | undefined {
  if (!canFire(p, now)) return;
  const heavy = p.heavy;
  delete p.heavy;
  p.ammo = ammoAt(p, now) - 1;
  if (!p.ammo) p.reloadUntil = now + reloadTime;
  else delete p.reloadUntil;
  p.ready = now + (p.bot ? 1450 : cooldown);
  return { id, heavy, actor: p.id, name: p.name, team: p.team, x: p.x, y: p.y,
    angle: p.aim ?? p.heading ?? (p.team ? Math.PI : 0) };
}

// Sweep relative to the moving tank so a fast crossing still counts.
function contact(m: Missile, dx: number, dy: number, p: Player, from: Point) {
  const x = (m.x - from.x) * arenaWidth, y = (m.y - from.y) * arenaHeight;
  const vx = (dx + from.x - p.x) * arenaWidth, vy = (dy + from.y - p.y) * arenaHeight;
  return circleHit(x, y, vx, vy, tankRadius + 4);
}

// Sweep the remaining fraction of the tick after each bank shot. Limit the
// lifetime of missiles trapped between parallel reflectors.
function traceMissile(m: Missile, map: Battlefield, players: Player[], previous: Map<Player, Point>, plays: Play[]) {
  let remaining = 1;
  while (remaining > 0) {
    const distance = 600 * tick / 1000 * remaining;
    const dx = Math.cos(m.angle) * distance / arenaWidth;
    const dy = Math.sin(m.angle) * distance / arenaHeight;
    const cover = obstruction(m, dx, dy, geometry(map).missileWalls);
    let at = cover?.at ?? Infinity;
    let target: Player | undefined;
    for (const p of players) {
      if (p.team === m.team || p.id === m.actor || p.dead || p.spectating) continue;
      const start = previous.get(p);
      const from = start && remaining < 1 ? {
        x: p.x + (start.x - p.x) * remaining, y: p.y + (start.y - p.y) * remaining,
      } : start ?? p;
      const t = contact(m, dx, dy, p, from);
      if (t <= 1 && t < at) {
        at = t;
        target = p;
      }
    }
    m.x += dx * Math.min(at, 1);
    m.y += dy * Math.min(at, 1);
    if (at === Infinity) return;
    if (target || cover?.wall.block.kind !== "reflector" || (m.bounces ?? 0) >= 6) return { target, cover };
    plays.push({ actor: m.actor, name: m.name, team: m.team, angle: m.angle,
      reflected: true, hit: { x: m.x, y: m.y } });
    m.bounces = (m.bounces ?? 0) + 1;
    m.angle = cover.vertical ? Math.PI - m.angle : -m.angle;
    remaining *= 1 - at;
  }
}

export function simulate(match: Match, players: Player[], previous: Map<Player, Point>, missiles: Missile[], now: number) {
  const plays: Play[] = [];
  if (match.phase !== "live") return plays;
  const pushes = new Map<Player, Point>();
  let kept = 0;
  for (const m of missiles) {
    const collision = traceMissile(m, match.map, players, previous, plays);
    if (!collision) {
      if (m.x >= 0 && m.x <= 1 && m.y >= 0 && m.y <= 1) missiles[kept++] = m;
      continue;
    }
    const { target, cover } = collision;
    const event = { actor: m.actor, name: m.name, team: m.team, angle: m.angle, hit: { x: m.x, y: m.y } };
    if (m.heavy) plays.push({ ...event, detonation: true });
    else if (!target) plays.push(event);

    // Count accuracy per shot, but damage and eliminations per victim.
    let counted = false;
    for (const victim of players) {
      if (victim.dead || victim.spectating || victim.team === m.team || victim.id === m.actor) continue;
      let angle = m.angle;
      let damage = 1;
      if (m.heavy) {
        const dx = victim.x - m.x, dy = victim.y - m.y;
        const range = Math.hypot(dx * arenaWidth, dy * arenaHeight);
        if (victim !== target) {
          if (range > blastRadius || obstruction(victim, -dx, -dy, geometry(match.map).missileWalls)) continue;
          angle = heading(m, victim);
        }
        damage = victim === target || range <= 36 ? maxHp : range <= 52 ? 2 : 1;
      } else if (victim !== target) continue;

      const stats = statsFor(match, m.actor);
      if (!counted) stats.hits++;
      counted = true;
      const blocked = victim.shield;
      if (blocked) delete victim.shield;
      else {
        damage = Math.min(damage, victim.hp);
        stats.damage += damage;
        victim.hp -= damage;
        if (!victim.hp) {
          victim.dead = true;
          victim.respawnAt = now + respawnTime;
          delete victim.heavy;
          match.alive[victim.team]--;
          match.frags[m.actor] = (match.frags[m.actor] ?? 0) + 1;
        } else {
          const push = pushes.get(victim) ?? { x: 0, y: 0 };
          push.x += Math.cos(angle) * 14;
          push.y += Math.sin(angle) * 14;
          pushes.set(victim, push);
        }
      }
      plays.push({ ...event, angle, target: victim.id, blocked, hp: victim.hp,
        hit: victim === target ? event.hit : { x: victim.x, y: victim.y },
        teamWipe: victim.dead && match.alive[victim.team] === 0 });
    }
    // Cover still protects the far side on the shot that destroys it.
    if (!target && cover) {
      const block = cover.wall.block;
      if (block.kind === "nexus" && block.team === m.team) continue;
      if (block.kind === "nexus") {
        const stats = statsFor(match, m.actor);
        if (!counted) stats.hits++;
        stats.damage++;
      }
      if (block.hp !== null && --block.hp === 0 && block.kind === "gate") {
        openLane(match.map, block.y + block.height / 2);
      }
    }
  }
  // Resolve the whole volley against the same movement paths before applying recoil.
  for (const [tank, push] of pushes) {
    if (!tank.dead) Object.assign(tank, travel(tank, push.x, push.y, match.map, players));
  }
  missiles.length = kept;
  if (match.map.walls.some(w => w.kind === "nexus" && w.hp === 0)) {
    missiles.length = 0;
    finish(match, players, now);
  }
  return plays;
}
