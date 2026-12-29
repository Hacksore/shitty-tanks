import assert from "node:assert/strict";
import test from "node:test";
import { advance, collisions, start } from "../src/worker/game.ts";
import { keys, arenaHeight, arenaWidth, speed, tick, cooldown, goal, impact, jailTime, roundTime, type Player, type Team } from "../src/protocol.ts";

function player(id: string, team: Team, x = .5): Player {
  return { id, team, x, y: .5, windows: false };
}

test("swept tip AABB catches tunneling and rejects near misses, idle and reverse motion", () => {
  const target = player("2", 1);
  const from = { x: .2, y: .5 };
  const actor = player("1", 0, .8);
  assert.ok(impact(from, actor, target) < .5);
  assert.equal(impact(from, actor, { x: .5, y: .514 }), Infinity);
  assert.equal(impact(actor, actor, target), Infinity);
  assert.equal(impact({ x: .502, y: .5 }, actor, target), Infinity);
  assert.ok(impact(from, player("1", 0, .487), target) < 1);
  assert.ok(impact(from, actor, { x: .5, y: .6 }, { x: .5, y: .4 }) < 1);
});

test("first rival hit scores once, blocks jailed attacks and permits a teammate rescue", () => {
  const a = player("1", 0, .6), b = player("2", 1), c = player("3", 1, .55);
  const players = [a, c, b];
  const match = start(players, 0);
  const hit = (actor: Player, now: number) =>
    collisions(match, players, new Map([[actor, { x: .4, y: .5 }]]), now);
  assert.deepEqual(hit(a, 100)[0].caught, ["2"]);
  assert.equal(b.jailed, 100 + jailTime);
  assert.equal(a.ready, 100 + cooldown);
  assert.deepEqual(hit(a, 110), []);
  assert.deepEqual(hit(b, 120), []);
  assert.deepEqual(hit(c, 200)[0].saved, ["2"]);
  assert.equal(b.jailed, undefined);
  assert.equal(b.shield, 3200);
  c.x = .9;
  assert.deepEqual(hit(a, 2000), []);
  assert.deepEqual(match.score, [2, 1]);
  match.score[0] = goal - 2;
  assert.deepEqual(hit(a, 3500)[0].caught, ["2"]);
  assert.equal(match.phase, "over");
  assert.equal(b.jailed, undefined);
  assert.deepEqual(hit(a, 5000), []);
  assert.deepEqual(start(players, match.ends).score, [0, 0]);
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
