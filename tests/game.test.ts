import assert from "node:assert/strict";
import test from "node:test";
import { respawn, generateMap, PowerUps, advance, advanceBot, collect, reload, fire, simulate, start } from "../src/worker/game.ts";
import { tankRadius, spawnInset, spawnRows, obstruction, maps, guideLength, ammoAt, reloadTime, geometry, type Battlefield, burstTime, rechargeTime, pickups, pickupTime, keys, arenaHeight, arenaWidth, speed, tick, cooldown, type Player, type Team } from "../src/protocol.ts";

const lane: Battlefield = { index: 0, walls: [{ kind: "stone", hp: null, x: 352, y: 284, width: 192, height: 32 }] };

function player(id: string, team: Team, x = .5): Player {
  return { id, name: id, team, x, y: .5, ammo: 3, hp: 3 };
}

test("WASD movement normalizes diagonals, cancels opposite keys and stops at the walls", () => {
  const p = player("1", 0);
  assert.equal(advance(p, keys.KeyW | keys.KeyS), false);
  assert.equal(advance(p, 0), false);
  advance(p, keys.KeyW | keys.KeyD);
  const distance = Math.hypot((p.x - .5) * arenaWidth, (p.y - .5) * arenaHeight);
  assert.ok(Math.abs(distance - speed * tick / 1000) < 1e-8);
  assert.ok(p.heading! < 0 && p.x > .5 && p.y < .5);
  advance(p, keys.KeyA | keys.KeyS);
  assert.ok(Math.abs(p.x - .5) < 1e-8 && Math.abs(p.y - .5) < 1e-8);
  p.x = .001;
  advance(p, keys.KeyA);
  assert.equal(p.x, 20 / arenaWidth);
  assert.equal(advance(p, keys.KeyA), false);
});

test("boost consumes a full charge and cannot repeat until charged", () => {
  const p = player("1", 0, .1);
  const step = speed * tick / 1000 / arenaWidth;
  for (let now = 0; now < burstTime; now += tick) advance(p, keys.KeyD, now, true);
  assert.ok(Math.abs(p.x - (.1 + step * 2.75 * burstTime / tick)) < 1e-8);
  assert.equal(p.refillAt, rechargeTime);
  const end = p.x;
  advance(p, keys.KeyD, burstTime, true);
  assert.ok(Math.abs(p.x - end - step) < 1e-8);
  advance(p, keys.KeyD, rechargeTime, true);
  assert.equal(p.refillAt, 2 * rechargeTime);
});

test("a bolt refills one crossing player, skips full bars and returns after eight seconds", () => {
  const returns = pickups.map(() => 0);
  const from = { x: pickups[0].x - 24 / arenaWidth, y: pickups[0].y };
  const a = player("1", 0, from.x), b = player("2", 1, from.x);
  a.y = b.y = from.y;
  advance(a, keys.KeyD, 100, true);
  advance(b, keys.KeyD, 100, true);
  assert.ok(collect(a, from, returns, 100));
  assert.equal(a.refillAt, undefined);
  assert.equal(collect(b, from, returns, 100), false);
  assert.equal(b.refillAt, 100 + rechargeTime);
  assert.equal(collect(a, from, returns, 100 + pickupTime), false);
  b.refillAt = 100 + pickupTime + rechargeTime;
  assert.ok(collect(b, from, returns, 100 + pickupTime));
});

test("Vim keys map to the same movement bits as WASD", () => {
  assert.deepEqual([keys.KeyH, keys.KeyJ, keys.KeyK, keys.KeyL],
                   [keys.KeyA, keys.KeyS, keys.KeyW, keys.KeyD]);
});

test("a committed burst cannot turn or stop early", () => {
  const a = player("a", 0);
  advance(a, keys.KeyD, 0, true);
  const x = a.x;
  advance(a, keys.KeyW, tick, false);
  advance(a, 0, tick * 2);
  assert.ok(a.x > x && a.y === .5);
  advance(a, keys.KeyW, burstTime);
  assert.ok(a.y < .5);
});

test("lane walls stop a burst and allow sliding", () => {
  const p = player("1", 0, 448 / arenaWidth);
  p.y = 250 / arenaHeight;
  advance(p, keys.KeyS, 0, true, lane);
  assert.equal(p.y * arenaHeight, 264);
  advance(p, keys.KeyS, tick, false, lane);
  assert.equal(p.y * arenaHeight, 264);
  const x = p.x;
  advance(p, keys.KeyS | keys.KeyD, burstTime, false, lane);
  assert.ok(p.x > x);
  assert.equal(p.y * arenaHeight, 264);

});

test("three separate hits eliminate a tank, ignoring allies and enforcing reload", () => {
  const a = player("a", 0), b = player("b", 1, .5 + 51.2 / arenaWidth), ally = player("c", 0, .51);
  const roster = [a, ally, b];
  const match = start(roster, 0);
  for (let i = 0; i < 3; i++) {
    const now = cooldown * i;
    const shots = [fire(a, i, now)!];
    assert.equal(fire(a, 4, now + cooldown - 1), undefined);
    const plays = simulate(match, roster, new Map(), shots, now);
    if (shots.length) plays.push(...simulate(match, roster, new Map(), shots, now + tick));
    assert.ok(Math.abs((b.x - .5) * arenaWidth - 51.2 - Math.min(i + 1, 2) * 14) < 1e-6);
    assert.equal(plays[0].target, b.id);
    assert.equal(!!plays[0].teamWipe, i === 2);
    assert.equal(shots.length, 0);
    assert.equal(ally.hp, 3);
    assert.equal(b.hp, 2 - i);
    assert.equal(match.frags[a.id] ?? 0, i === 2 ? 1 : 0);
    assert.equal(match.phase, "live");
  }
  assert.deepEqual(match.alive, [2, 0]);
  assert.equal(match.stats[a.id].damage, 3);
  assert.equal(match.stats[a.id].hits, 3);
  assert.equal(fire(b, 5, 5000), undefined);
  assert.equal(respawn(match, roster, b.respawnAt! - 1), false);
  assert.equal(respawn(match, roster, b.respawnAt!), true);
  assert.equal(b.x, (arenaWidth - spawnInset) / arenaWidth);
  assert.equal(b.hp, 3);
  assert.deepEqual(match.alive, [2, 1]);
  assert.deepEqual(start(roster, 6000).frags, {});
  assert.equal(a.ammo, 3);
  assert.equal(b.hp, 3);
  assert.ok(!b.dead);
});

test("walls absorb missiles and completed rounds ignore shots", () => {
  const a = player("a", 0, 325 / arenaWidth), b = player("b", 1, 570 / arenaWidth);
  a.y = b.y = 300 / arenaHeight;
  const match = start([a,b], 0, lane);
  const shots = [fire(a, 1, 0)!];
  simulate(match, [a,b], new Map(), shots, 0);
  assert.equal(shots.length, 0);
  b.x = a.x;
  match.phase = "over";
  simulate(match, [a,b], new Map(), [fire(a, 2, cooldown)!], cooldown);
  assert.equal(b.hp, 3);
});

test("shared health packs heal once along a movement path and respawn away from tanks and cover", () => {
  const packs = new PowerUps();
  const tank = player("a", 0);
  assert.ok(packs.spawn([tank], 0, lane));
  assert.equal(packs.active.length, 4);
  assert.equal(packs.waiting, false);
  const first = packs.active.find(pack => pack.kind === "medkit")!;
  const from = { x: first.x - 52 / arenaWidth, y: first.y };
  tank.x = first.x + 52 / arenaWidth;
  tank.y = first.y;
  assert.equal(packs.collect(tank, from, 100), false);
  tank.hp = 2;
  assert.equal(packs.collect({ ...tank, spectating: true }, from, 100), false);
  assert.equal(packs.collect({ ...tank, dead: true, hp: 0 }, from, 100), false);
  assert.ok(packs.collect(tank, from, 100));
  assert.equal(tank.hp, 3);
  assert.equal(packs.active.length, 3);
  assert.equal(packs.collect({ ...tank, hp: 1 }, first, 100), false);
  assert.equal(packs.spawn([tank], 8099), false);
  assert.ok(packs.spawn([tank], 14100, lane));
  assert.equal(packs.active.length, 4);
  const { x, y, kind } = packs.active.at(-1)!;
  assert.equal(kind, "medkit");
  for (const p of [tank, ...pickups, ...packs.active.slice(0, -1)]) {
    assert.ok(Math.hypot((x - p.x) * arenaWidth, (y - p.y) * arenaHeight) >= 96);
  }
  for (const w of lane.walls) {
    assert.ok(x * arenaWidth < w.x - 48 || x * arenaWidth > w.x + w.width + 48 ||
      y * arenaHeight < w.y - 48 || y * arenaHeight > w.y + w.height + 48);
  }
});

test("shields block exactly one missile, never stack and reset on rematch", () => {
  const packs = new PowerUps();
  const tank = player("a", 0), enemy = player("b", 1);
  const roster = [tank, enemy];
  const match = start(roster, 0);
  packs.spawn(roster, 0);
  function takeShield(now: number) {
    const shield = packs.active.find(pack => pack.kind === "shield")!;
    tank.x = shield.x;
    tank.y = shield.y;
    return packs.collect(tank, tank, now);
  }
  assert.ok(takeShield(0));
  assert.equal(tank.hp, 3);
  assert.equal(takeShield(1), false);
  assert.equal(packs.active.length, 3);
  enemy.x = tank.x + 51.2 / arenaWidth;
  enemy.y = tank.y;
  enemy.aim = Math.PI;
  const shot = fire(enemy, 1, 100)!;
  const shots = [shot, { ...shot, id: 2 }];
  const hits = simulate(match, roster, new Map(), shots, 100);
  assert.equal(shots.length, 0);
  assert.equal(hits[0].blocked, true);
  assert.equal(match.stats[enemy.id].hits, 2);
  assert.equal(match.stats[enemy.id].damage, 1);
  assert.equal(hits[0].hp, 3);
  assert.ok(!hits[1].blocked);
  assert.equal(tank.hp, 2);
  assert.ok(!tank.shield);
  assert.deepEqual(match.alive, [1, 1]);
  assert.ok(takeShield(200));
  assert.equal(packs.spawn(roster, 7999), false);
  assert.ok(packs.spawn(roster, 14200));
  assert.equal(packs.active.filter(pack => pack.kind === "shield").length, 2);
  start(roster, 15000);
  assert.ok(!tank.shield);
});

test("three shots force a 1.8-second reload, including while holding fire", () => {
  const p = player("a", 0);
  for (let i = 0; i < 3; i++) {
    assert.ok(fire(p, i, i * cooldown));
    assert.equal(ammoAt(p, i * cooldown), 2 - i);
  }
  const ready = 2 * cooldown + 1800;
  assert.equal(p.reloadUntil, ready);
  assert.equal(reload(p, ready - 1), false);
  assert.equal(fire(p, 4, ready - 1), undefined);
  assert.equal(ammoAt(p, ready), 3);
  assert.ok(fire(p, 4, ready));
  assert.equal(ammoAt(p, ready), 2);
});

test("manual reload locks firing and refills the entire magazine", () => {
  const p = player("a", 0);
  assert.equal(reload(p, 0), false);
  fire(p, 1, 0);
  assert.ok(reload(p, 100));
  assert.equal(fire(p, 2, reloadTime), undefined);
  assert.equal(ammoAt(p, reloadTime + 100), 3);
  assert.equal(reload(p, reloadTime + 100), false);
});

test("arrow keys use the same movement as WASD", () => {
  assert.deepEqual([keys.ArrowLeft, keys.ArrowDown, keys.ArrowUp, keys.ArrowRight],
    [keys.KeyA, keys.KeyS, keys.KeyW, keys.KeyD]);
});

test("the aim guide and missiles stop at the same cover on every map", () => {
  for (const [index, theme] of maps.entries()) {
    const map = generateMap(index);
    const wall = map.walls[0];
    const shooter = player("a", 0, (wall.x - 28) / arenaWidth);
    shooter.y = (wall.y + wall.height / 2) / arenaHeight;
    const match = start([shooter, player("b", 1, .9)], 0, map);
    assert.ok(Math.abs(guideLength(shooter, 0, map) - 24) < 1e-6, theme.name);
    const shots = [fire(shooter, 1, 0)!];
    const [play] = simulate(match, [shooter], new Map(), shots, 0);
    assert.ok(Math.abs(play.hit.x * arenaWidth - wall.x + 4) < 1e-6);
    assert.equal(shots.length, 0);
    advance(shooter, keys.KeyD, 100, true, map);
    assert.ok(Math.abs(shooter.x * arenaWidth - wall.x + 20) < 1e-6);
    for (const bolt of pickups) {
      assert.ok(!geometry(map).tankWalls.some(w => bolt.x > w.left && bolt.x < w.right &&
        bolt.y > w.top && bolt.y < w.bottom), theme.name);
    }
  }
});

test("knockback stops at walls and a shield absorbs the entire impulse", () => {
  const a = player("a", 0, 280 / arenaWidth), b = player("b", 1, 328 / arenaWidth);
  a.y = b.y = 300 / arenaHeight;
  const match = start([a, b], 0, lane);
  b.shield = true;
  simulate(match, [a,b], new Map(), [fire(a, 1, 0)!], 0);
  assert.equal(b.x * arenaWidth, 328);
  simulate(match, [a,b], new Map(), [fire(a, 2, cooldown)!], cooldown);
  assert.equal(b.x * arenaWidth, 332);
  assert.equal(b.hp, 2);
});

test("crate, reinforced and permanent cover share damage with the guide and movement", () => {
  for (const [kind,hp] of [["crate",3],["reinforced",5],["stone",null]] as const) {
    const block = {kind, hp, x: 400, y: 368, width: 64, height: 64};
    const map = {index: 0, walls: [block]};
    const a = player("a", 0, 372 / arenaWidth), b = player("b", 1, .9);
    a.y = b.y = 400 / arenaHeight;
    const match = start([a,b], 0, map);
    for (let i = 0; i < (hp ?? 8); i++) {
      const now = i * 2100;
      assert.ok(Math.abs(guideLength(a, 0, map) - 24) < 1e-6);
      simulate(match, [a,b], new Map(), [fire(a,i,now)!], now);
      assert.equal(block.hp, hp === null ? null : hp - i - 1);
    }
    assert.equal(guideLength(a, 0, map) > 100, hp !== null);
    for (let i = 0; i < 16; i++) advance(a, keys.KeyD, 20000 + i * tick, false, map);
    assert.equal(a.x * arenaWidth > 464, hp !== null);
  }
});

test("new procedural layouts are symmetric, separated and vary between rounds", () => {
  for (const index of maps.keys()) {
    const a = generateMap(index);
    assert.notDeepEqual(a.walls, generateMap(index).walls);
    assert.equal(a.walls.filter(w => w.kind === "reflector").length, 2);
    assert.ok(a.walls.some(w => w.kind === "crate"));
    assert.ok(a.walls.some(w => w.kind === "stone"));
    for (const w of a.walls) {
      assert.ok(a.walls.some(r => r.x === arenaWidth - w.x - w.width && r.y === w.y && r.kind === w.kind));
      for (const r of a.walls) if (r !== w) {
        assert.ok(r.x >= w.x+w.width+64 || w.x >= r.x+r.width+64 || r.y >= w.y+w.height+64 || w.y >= r.y+r.height+64);
      }
    }
  }
});

test("permanent base walls shield every spawn and leave clear exits", () => {
  for (const index of maps.keys()) {
    const map = generateMap(index);
    const { missileWalls, tankWalls } = geometry(map);
    for (const team of [0, 1] as const) {
      const dx = team ? -1 : 1;
      const x = team ? 1 - spawnInset / arenaWidth : spawnInset / arenaWidth;
      for (const y of spawnRows) {
        for (const target of spawnRows) {
          const hit = obstruction({ x, y }, 1 - 2 * x, target - y, missileWalls);
          assert.equal(hit?.wall.block.kind, "bastion");
          assert.equal(hit?.wall.block.hp, null);
          assert.ok(hit!.at < .1);
        }
        for (const dy of [-76, 76]) {
          assert.equal(obstruction({ x, y }, 0, dy / arenaHeight, tankWalls), undefined);
          assert.equal(obstruction({ x, y: y + dy / arenaHeight }, dx * 120 / arenaWidth, 0, tankWalls), undefined);
        }
      }
    }
  }
});

test("bank shots keep their speed, hit enemies and credit the original shooter", () => {
  const map: Battlefield = {index: 0, walls: [
    {kind: "reflector", x: 400, y: 360, width: 64, height: 80, hp: null},
  ]};
  const a = player("a", 0, 316 / arenaWidth), b = player("b", 1, 316 / arenaWidth);
  a.y = 320 / arenaHeight;
  b.y = 480 / arenaHeight;
  const match = start([a, b], 0, map);
  a.aim = Math.PI / 4;
  b.hp = 1;
  const shots = [fire(a, 1, 0)!];
  const plays = Array.from({length: 4}, (_, i) => simulate(match, [a,b], new Map(), shots, i*tick)).flat();
  assert.equal(plays.length, 1);
  assert.equal(plays[0].reflected, true);
  assert.equal(shots[0].angle, 3 * Math.PI / 4);
  assert.ok(Math.abs(shots[0].x * arenaWidth - (396 - (120 / Math.SQRT2 - 80))) < 1e-6);
  for (let i = 4; i < 8; i++) simulate(match, [a,b], new Map(), shots, i*tick);
  assert.equal(b.hp, 0);
  assert.equal(match.frags.a, 1);
  assert.equal(match.stats.a.hits, 1);
});

test("horizontal reflectors reverse vertical shots and trapped shots expire", () => {
  const map: Battlefield = {index: 0, walls: [296, 440].map(y =>
    ({kind: "reflector", x: 608, y, width: 64, height: 64, hp: null}))};
  const a = player("a", 0), b = player("b", 1, .9);
  a.x = 640 / arenaWidth;
  a.y = 400 / arenaHeight;
  const match = start([a,b], 0, map);
  a.aim = Math.PI / 2;
  const shots = [fire(a, 1, 0)!];
  const plays = Array.from({length: 20}, (_, i) => simulate(match, [a,b], new Map(), shots, i*tick)).flat();
  assert.equal(plays[1].angle, -Math.PI / 2);
  assert.equal(plays.filter(p => p.reflected).length, 6);
  assert.equal(shots.length, 0);
});

test("a solo player can practice without triggering a team wipe", () => {
  const p = player("solo", 0);
  const match = start([p], 0);
  match.botsEnabled = false;
  simulate(match, [p], new Map(), [fire(p, 1, 0)!], tick);
  assert.equal(match.phase, "live");
});

test("boosts stop at allied and enemy hulls, then allow sliding and reversing", () => {
  for (const team of [0, 1] as const) {
    const a = player("a", 0, 200 / arenaWidth);
    const b = player("b", team, 250 / arenaWidth);
    const roster = [a, b];
    advance(a, keys.KeyD, 0, true, undefined, roster);
    for (let t = tick; t < burstTime; t += tick) advance(a, 0, t, false, undefined, roster);
    assert.ok(Math.abs(a.x * arenaWidth - (250 - 2 * tankRadius)) < 1e-8);
    assert.equal(b.x, 250 / arenaWidth);
    assert.ok(advance(a, keys.KeyD | keys.KeyS, burstTime, false, undefined, roster));
    assert.ok(a.y > b.y);
    assert.ok(advance(a, keys.KeyA, burstTime + tick, false, undefined, roster));
    assert.ok(a.x * arenaWidth < 210);
  }
});

test("dead tanks and spectators are passable", () => {
  const a = player("a", 0, 200 / arenaWidth);
  const dead = { ...player("b", 1, 242 / arenaWidth), dead: true };
  const watching = { ...player("c", 0, 244 / arenaWidth), spectating: true };
  for (let i = 0; i < 14; i++) advance(a, keys.KeyD, i * tick, false, undefined, [a, dead, watching]);
  assert.ok(a.x * arenaWidth > 284);
});

test("knockback stops at the next tank without moving it", () => {
  const a = player("a", 0, 200 / arenaWidth);
  const b = player("b", 1, 250 / arenaWidth);
  const c = player("c", 1, 295 / arenaWidth);
  const roster = [a, b, c];
  simulate(start(roster, 0), roster, new Map(), [fire(a, 1, 0)!], 0);
  assert.equal(b.hp, 2);
  assert.equal(b.x * arenaWidth, 255);
  assert.equal(c.x * arenaWidth, 295);
});

test("bots steer around a stationary teammate and keep hull clearance", () => {
  const bot = { ...player("b1", 0, 200 / arenaWidth), bot: true };
  const ally = player("ally", 0, 240 / arenaWidth);
  const target = player("target", 1, 900 / arenaWidth);
  for (let i = 0; i < 45; i++) {
    advanceBot(bot, [bot, ally, target], i * tick);
    assert.ok(Math.hypot((bot.x - ally.x) * arenaWidth, (bot.y - ally.y) * arenaHeight) >= 2 * tankRadius - 1e-8);
  }
  assert.ok(bot.x > ally.x);
});
