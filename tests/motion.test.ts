import assert from "node:assert/strict";
import test from "node:test";
import { motion } from "../src/client/cursor.ts";
import { advanceBot } from "../src/worker/game.ts";
import { arenaHeight, arenaWidth, speed, tick, type Player } from "../src/protocol.ts";

test("bot movement stays continuous through uneven packet arrivals and wraps angles", () => {
  const path = motion();
  const pose = (x: number, angle = 0) => ({ x, y: 0, angle });
  path.push(pose(0, Math.PI - .1), 0, 1000, true, true);
  path.push(pose(10, -Math.PI + .1), 50, 1050, true, false);
  assert.ok(Math.abs(path.sample(95).angle - Math.PI) < 1e-8);
  path.push(pose(20), 115, 1100, true, false);
  assert.equal(path.sample(120).x, 10);
  path.push(pose(30), 138, 1150, true, false);
  for (let t = 140; t <= 220; t += 5) {
    assert.ok(Math.abs(path.sample(t).x - (t - 70) / 5) < 1e-8);
  }
  assert.equal(path.pending(), false);
  path.push(pose(40), 400, 1400, true, false);
  path.push(pose(0), 430, 1430, true, true);
  assert.equal(path.sample(450).x, 0);
  assert.equal(path.pending(), false);
});

test("bots advance on every tick at the previous average pace", () => {
  const bot: Player = { id: "b1", bot: true, name: "Bot", team: 0, windows: true, x: .1, y: .5 };
  const rival: Player = { ...bot, id: "1", team: 1, bot: false, x: .9 };
  for (let i = 0; i < 40; i++) {
    const { x, y } = bot;
    assert.ok(advanceBot(bot, [bot, rival], i * tick));
    const distance = Math.hypot((bot.x - x) * arenaWidth, (bot.y - y) * arenaHeight);
    assert.ok(Math.abs(distance - speed * .73 * tick / 1000) < 1e-8);
  }
});

test("bots go around a divider to reach a rival in the next lane", () => {
  const bot: Player = { id: "b1", bot: true, name: "Bot", team: 0, windows: true,
    x: 448 / arenaWidth, y: 220 / arenaHeight, refillAt: 10000 };
  const rival: Player = { ...bot, id: "1", team: 1, bot: false, y: .5 };
  for (let i = 0; i < 80; i++) {
    advanceBot(bot, [bot, rival], i * tick);
    const x = bot.x * arenaWidth, y = bot.y * arenaHeight;
    assert.ok(x <= 332 || x >= 564 || y <= 264 || y >= 336);
    if (Math.hypot(x - 448, y - 400) < 50) return;
  }
  assert.fail("bot never reached the rival");
});
