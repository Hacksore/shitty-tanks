import assert from "node:assert/strict";
import test from "node:test";
import { arenaWidth, arenaHeight, cooldown, heavyRespawn, pickups, type Player, type Team } from "../src/protocol.ts";
import { collect, fire, simulate, start } from "../src/worker/game.ts";

function tank(id: string, team: Team, x: number, y = 400): Player {
  return { id, name: id, team, x: x / arenaWidth, y: y / arenaHeight, hp: 3, ammo: 3 };
}

test("the center pad grants one heavy shot, never stacks and resets on rematch", () => {
  const a = tank("a", 0, arenaWidth / 2, arenaHeight / 2), b = tank("b", 1, arenaWidth / 2, arenaHeight / 2);
  const returns = pickups.map(() => 0);
  assert.ok(collect(a, a, returns, 100));
  assert.equal(a.heavy, true);
  assert.equal(collect(b, b, returns, 99 + heavyRespawn), false);
  assert.equal(collect(a, a, returns, 100 + heavyRespawn), false);
  assert.ok(collect(b, b, returns, 100 + heavyRespawn));
  a.ready = 30000;
  assert.equal(fire(a, 1, 29999), undefined);
  assert.equal(fire(a, 1, 30000)?.heavy, true);
  assert.equal(a.ammo, 2);
  assert.equal(fire(a, 2, 30000 + cooldown)?.heavy, undefined);
  start([a,b], 40000);
  assert.equal(b.heavy, undefined);
});

test("one rocket scores one hit and damages enemies in concentric bands", () => {
  const shooter = tank("a", 0, 300);
  // The rocket hits the front of the first hull at (326, 400).
  const direct = tank("direct", 1, 350);
  const close = tank("close", 1, 326, 434);
  const middle = tank("middle", 1, 326, 352);
  const edge = tank("edge", 1, 394);
  const outside = tank("outside", 1, 326, 475);
  const ally = tank("ally", 0, 278, 440);
  const players = [shooter, direct, close, middle, edge, outside, ally];
  const match = start(players, 0);
  shooter.heavy = true;
  const shots = [fire(shooter, 1, 0)!];
  const plays = simulate(match, players, new Map(), shots, 0);
  assert.equal(shots.length, 0);
  assert.deepEqual(players.map(p => p.hp), [3, 0, 0, 1, 2, 3, 3]);
  assert.deepEqual(match.alive, [2, 3]);
  assert.equal(match.frags.a, 2);
  assert.equal(match.stats.a.hits, 1);
  assert.equal(match.stats.a.damage, 9);
  assert.equal(plays.filter(p => p.detonation).length, 1);
  assert.equal(plays.filter(p => p.target).length, 4);
});

test("shields absorb heavy shots and splash, and damage is capped at remaining HP", () => {
  const a = tank("a", 0, 300), b = tank("b", 1, 350), c = tank("c", 1, 326, 434), d = tank("d", 1, 326, 352);
  const players = [a,b,c,d];
  const match = start(players, 0);
  a.heavy = b.shield = c.shield = true;
  d.hp = 1;
  simulate(match, players, new Map(), [fire(a, 1, 0)!], 0);
  assert.ok(!b.shield && !c.shield);
  assert.deepEqual(players.map(p => p.hp), [3, 3, 3, 0]);
  assert.equal(match.stats.a.damage, 1);
});

test("rockets detonate against cover and do not splash through it", () => {
  const a = tank("a", 0, 300), b = tank("b", 1, 382), c = tank("c", 1, 305, 450);
  const players = [a,b,c];
  const match = start(players, 0, { index: 0, walls: [
    { x: 330, y: 350, width: 30, height: 100, kind: "stone", hp: null },
  ] });
  a.heavy = true;
  const plays = simulate(match, players, new Map(), [fire(a, 1, 0)!], 0);
  assert.ok(plays[0].detonation);
  assert.deepEqual(players.map(p => p.hp), [3, 3, 2]);
});
