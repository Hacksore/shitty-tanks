import assert from "node:assert/strict";
import test from "node:test";
import { advance, collect, collisions, start } from "../src/worker/game.ts";
import { burstTime, rechargeTime, pickups, pickupTime, keys, arenaHeight, arenaWidth, speed, tick, cooldown, impact, roundTime, type Player, type Team } from "../src/protocol.ts";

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

test("one life per seat, wipe ends the round and the next round restores all six", () => {
  const players = Array.from({ length: 6 }, (_, i) => player(String(i), i < 3 ? 0 : 1, i < 3 ? .6 : .5));
  players[4].x = .52;
  players[5].x = .54;
  const match = start(players, 0);
  const hit = (actor: Player, now: number) =>
    collisions(match, players, new Map([[actor, { x: .4, y: .5 }]]), now);
  assert.equal(hit(players[0], 100)[0].target, "3");
  assert.equal(players[3].dead, true);
  assert.equal(advance(players[3], keys.KeyD), false);
  assert.deepEqual(hit(players[3], 110), []);
  assert.equal(players[0].ready, 100 + cooldown);
  assert.deepEqual(hit(players[0], 110), []);
  assert.equal(hit(players[1], 120)[0].target, "4");
  assert.deepEqual(match.alive, [3, 1]);
  assert.equal(match.phase, "live");
  assert.equal(hit(players[2], 130)[0].target, "5");
  assert.deepEqual(match.alive, [3, 0]);
  assert.equal(match.phase, "over");
  assert.deepEqual(hit(players[0], 5000), []);
  assert.deepEqual(start(players, match.ends).alive, [3, 3]);
  assert.ok(players.every(p => !p.dead && !p.ready));
});

test("allies cannot score against each other", () => {
  const a = player("1", 0, .6), b = player("2", 0);
  const players = [a, b];
  const match = start(players, 0);
  assert.deepEqual(collisions(match, players, new Map([[a, { x: .4, y: .5 }]]), 100), []);
  assert.deepEqual(match.alive, [2, 0]);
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

test("boost wins mutual hits regardless of cursor style or roster order", () => {
  for (const reverse of [true, false]) {
    const a = player("a", 0, .5 - 34 / arenaWidth);
    const b = player("b", 1, .5 + 34 / arenaWidth);
    b.windows = true;
    const roster = reverse ? [b, a] : [a, b];
    const match = start(roster, 0);
    const previous = new Map([[a, { ...a }], [b, { ...b }]]);
    advance(a, keys.KeyD, 100, true);
    advance(b, keys.KeyA, 100);
    const [hit] = collisions(match, roster, previous, 100);
    assert.ok(hit.duel);
    assert.equal(hit.actor, a.id);
    assert.equal(b.dead, true);
  }
});

test("matched charges bounce both players out of reach and interrupt boost", () => {
  const a = player("a", 0, .47), b = player("b", 1, .53);
  b.windows = true;
  const roster = [a, b];
  const match = start(roster, 0);
  const previous = new Map([[a, { ...a }], [b, { ...b }]]);
  advance(a, keys.KeyD, 100, true);
  advance(b, keys.KeyA, 100, true);
  assert.ok(collisions(match, roster, previous, 100)[0].clash);
  assert.deepEqual(match.alive, [1, 1]);
  assert.ok(a.x < .47 && b.x > .53);
  for (const p of roster) {
    assert.equal(p.ready, 450);
    assert.equal(p.burstUntil, undefined);
  }
});

test("a committed burst cannot turn, stop early or dodge", () => {
  const a = player("a", 0);
  advance(a, keys.KeyD, 0, true);
  const x = a.x;
  advance(a, keys.KeyW, tick, false, "q");
  advance(a, 0, tick * 2);
  assert.ok(a.x > x && a.y === .5);
  assert.equal(a.dodgeReady, undefined);
  advance(a, keys.KeyW, burstTime);
  assert.ok(a.y < .5);
});

test("sidesteps follow facing, respect walls and cooldown, and prevent both hits", () => {
  const a = player("a", 0), b = player("b", 1);
  const roster = [a, b];
  const match = start(roster, 0);
  a.y = 0;
  assert.equal(advance(a, 0, 0, false, "q"), false);
  a.y = .5;
  assert.ok(advance(a, 0, 0, false, "q"));
  assert.equal(a.y, .5 - 104 / arenaHeight);
  assert.equal(advance(a, 0, 200, false, "e"), false);
  b.y = a.y;
  const previous = new Map([[a, { x: .48, y: a.y }], [b, { x: .52, y: b.y }]]);
  assert.deepEqual(collisions(match, roster, previous, 150), []);
  assert.ok(collisions(match, roster, previous, 180)[0].clash);
  const y = a.y;
  assert.ok(advance(a, 0, 2500, false, "e"));
  assert.ok(a.y > y);
});

test("lane walls stop a burst, block a full sidestep and allow sliding", () => {
  const p = player("1", 0, 448 / arenaWidth);
  p.y = 250 / arenaHeight;
  advance(p, keys.KeyS, 0, true);
  assert.equal(p.y * arenaHeight, 264);
  advance(p, keys.KeyS, tick);
  assert.equal(p.y * arenaHeight, 264);
  const x = p.x;
  advance(p, keys.KeyS | keys.KeyD, burstTime);
  assert.ok(p.x > x);
  assert.equal(p.y * arenaHeight, 264);

  const q = player("2", 0, x);
  q.y = 250 / arenaHeight;
  advance(q, 0, 0, false, "e");
  assert.equal(q.y * arenaHeight, 264);
  assert.equal(advance(q, 0, 3000, false, "e"), false);
  assert.ok(q.dodgeReady! < 3000);
});

test("a direct approach beats a glancing tip hit at equal movement speed", () => {
  const a = player("a", 0), b = player("b", 1, .5 + 52 / arenaWidth);
  const roster = [a, b];
  const match = start(roster, 0);
  const previous = new Map([[a, { ...a }], [b, { ...b }]]);
  advance(a, keys.KeyD, 100);
  advance(b, keys.KeyA | keys.KeyW, 100);
  const [hit] = collisions(match, roster, previous, 100);
  assert.ok(hit.duel);
  assert.equal(hit.actor, a.id);
});
