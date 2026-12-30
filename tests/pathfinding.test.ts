import assert from "node:assert/strict";
import test from "node:test";
import { advanceBot, generateMap } from "../src/worker/game.ts";
import { nextWaypoint } from "../src/worker/pathfinding.ts";
import { arenaHeight, arenaWidth, geometry, maps, obstruction, spawnInset, spawnRows, tick,
  type Battlefield, type Block, type Player, type Point } from "../src/protocol.ts";

const at = (x: number, y: number) => ({ x: x / arenaWidth, y: y / arenaHeight });
const wall = (x: number, y: number, width: number, height: number): Block =>
  ({ x, y, width, height, kind: "stone", hp: null });

function pursue(map: Battlefield, start: Point, end: Point) {
  const bot: Player = { ...start, id: "b1", bot: true, name: "Bot", team: 0, hp: 3, ammo: 3 };
  const rival: Player = { ...bot, ...end, id: "rival", team: 1, bot: false };
  const bounds = geometry(map).tankWalls;
  for (let i = 0; i < 400; i++) {
    advanceBot(bot, [bot, rival], tick * i, map);
    for (const w of bounds) {
      assert.ok(bot.x <= w.left || bot.x >= w.right || bot.y <= w.top || bot.y >= w.bottom);
    }
    const dx = end.x - bot.x, dy = end.y - bot.y;
    if (Math.hypot(dx * arenaWidth, dy * arenaHeight) < 340 && !obstruction(bot, dx, dy, bounds)) return;
  }
  assert.fail("bot did not reach open firing range within 20 seconds");
}

test("A* backs out of a U-shaped dead end to reach the far side", () => {
  const map = { index: 0, walls: [wall(300, 200, 350, 40), wall(610, 240, 40, 320), wall(300, 560, 350, 40)] };
  const bot = at(540, 400), target = at(950, 400);
  assert.ok(nextWaypoint(map, bot, target)!.x < bot.x);
  pursue(map, bot, target);
});

test("a tank fits through a 44px passage but cannot cut through a 36px gap", () => {
  const corridor = (gap: number) => ({ index: 0, walls: [
    wall(400, 0, 120, 300), wall(400, 300 + gap, 120, arenaHeight - 300 - gap),
  ] });
  const bot = at(100, 500), target = at(900, 500);
  assert.equal(nextWaypoint(corridor(36), bot, target), undefined);
  pursue(corridor(44), bot, target);
});

test("routes adapt to target motion and destruction even when another wall still blocks the shot", () => {
  const crate: Block = { ...wall(300, 150, 60, 450), kind: "crate", hp: 1 };
  const map = { index: 0, walls: [crate, wall(800, 350, 60, 100)] };
  const bot = at(100, 400), target = at(1100, 400);
  assert.ok(nextWaypoint(map, bot, target)!.y > bot.y);
  target.y = .1;
  assert.ok(nextWaypoint(map, bot, target)!.y < bot.y);
  target.y = .5;
  assert.ok(nextWaypoint(map, bot, target)!.x < .5);
  crate.hp = 0;
  assert.ok(nextWaypoint(map, bot, target)!.x > .5);
});

test("bots from all five spawns push into Nexus firing range on both sides", () => {
  let seed = 42;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  for (const index of maps.keys()) {
    const map = generateMap(index, random);
    const x = spawnInset / arenaWidth;
    for (const team of [0, 1] as const) for (const y of spawnRows) {
      const bot: Player = { x: team ? 1-x : x, y, id: "b1", bot: true, name: "Bot", team, hp: 3, ammo: 3 };
      for (let i = 0; i < 400 && bot.aim === undefined; i++) advanceBot(bot, [bot], i * tick, map);
      assert.ok(bot.aim !== undefined);
      const hit = obstruction(bot, 500 * Math.cos(bot.aim) / arenaWidth, 500 * Math.sin(bot.aim) / arenaHeight, geometry(map).missileWalls);
      assert.equal(hit?.wall.block.kind, "nexus");
      assert.notEqual(hit?.wall.block.team, team);
    }
  }
});
