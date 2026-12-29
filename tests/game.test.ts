import assert from "node:assert/strict";
import test from "node:test";
import { advance, collect, collisions, start } from "../src/worker/game.ts";
import { burstTime, rechargeTime, pickups, pickupTime, keys, arenaHeight, arenaWidth, speed, tick, cooldown, goal, impact, shieldTime, roundTime, type Player, type Team } from "../src/protocol.ts";

function player(id: string, team: Team, x = .5): Player {
  return { id, name: id, team, x, y: .5, windows: false };
}

test("swept tip AABB catches tunneling and rejects near misses, idle and reverse motion", () => {
  const target = player("2", 1);
  const from = { x: .2, y: .5 };
  const actor = player("1", 0, .8);
  assert.ok(impact(from, actor, target) < .5);
  assert.ok(impact(from, actor, { x: .5, y: .5 + 24 / arenaHeight }) < 1);
  assert.equal(impact(from, actor, { x: .5, y: .5 + 26 / arenaHeight }), Infinity);
  assert.equal(impact(actor, actor, target), Infinity);
  assert.equal(impact({ x: .502, y: .5 }, actor, target), Infinity);
  assert.ok(impact(from, player("1", 0, .487), target) < 1);
  assert.ok(impact(from, actor, { x: .5, y: .6 }, { x: .5, y: .4 }) < 1);
});

test("a hit preserves the explosion site and immediately respawns a mobile, protected rival", () => {
  const a = player("1", 0, .6), b = player("2", 1), c = player("3", 1, .55);
  const players = [a, c, b];
  const match = start(players, 0);
  const hit = (now: number) =>
    collisions(match, players, new Map([[a, { x: .4, y: .5 }]]), now);
  assert.deepEqual(hit(100), [{ actor: a.id, target: b.id, hit: { x: .5, y: .5 } }]);
  assert.notEqual(b.x, .5);
  assert.equal(b.shield, 100 + shieldTime);
  assert.equal(advance(b, keys.KeyD), true);
  assert.equal(a.ready, 100 + cooldown);
  assert.deepEqual(hit(110), []);
  c.x = .9;
  b.x = b.y = .5;
  assert.deepEqual(hit(2000), []);
  assert.deepEqual(match.score, [2, 0]);
  match.score[0] = goal - 2;
  assert.equal(hit(3500)[0].target, b.id);
  assert.equal(match.phase, "over");
  assert.deepEqual(hit(5000), []);
  assert.deepEqual(start(players, match.ends).score, [0, 0]);
});

test("allies cannot score against each other", () => {
  const a = player("1", 0, .6), b = player("2", 0);
  const players = [a, b];
  const match = start(players, 0);
  assert.deepEqual(collisions(match, players, new Map([[a, { x: .4, y: .5 }]]), 100), []);
  assert.deepEqual(match.score, [0, 0]);
});

test("no attacks after the timer expires", () => {
  const a = player("1", 0), b = player("2", 1);
  const match = start([a, b], 0);
  assert.deepEqual(collisions(match, [a,b], new Map([[a, { x: .4, y: .5 }]]), roundTime), []);
});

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
  assert.equal(p.x, 0);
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
  const from = { x: .5 - 24 / arenaWidth, y: .5 };
  const a = player("1", 0, from.x), b = player("2", 1, from.x);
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
