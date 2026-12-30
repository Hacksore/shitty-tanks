import assert from "node:assert/strict";
import test from "node:test";
import { arenaHeight, arenaWidth, tick, type Player, nexus, nexusWinner, type Missile, type Team } from "../src/protocol.ts";
import { advanceBot, fire, generateMap, simulate, start } from "../src/worker/game.ts";

function shot(side: Team, team: Team, heavy = false): Missile {
  const x = side ? arenaWidth - 380 : 380;
  return { id: team, actor: String(team), name: "Driver", team, heavy,
    x: x / arenaWidth, y: .5, angle: side ? 0 : Math.PI };
}

test("both bases absorb friendly fire and take six direct enemy hits, even with heavy ammo", () => {
  for (const team of [0, 1] as const) {
    const map = generateMap(0);
    const match = start([], 0, map);
    const enemy: Team = team ? 0 : 1;
    simulate(match, [], new Map(), [shot(team, team, true)], 1);
    assert.equal(nexus(map, team)?.hp, 6);
    for (let i = 1; i <= 6; i++) {
      simulate(match, [], new Map(), [shot(enemy, team, i === 1)], i * 1000);
      assert.equal(nexus(map, enemy)?.hp, 6 - i);
      assert.equal(match.phase, i === 6 ? "over" : "live");
    }
    assert.equal(nexusWinner(map), team);
    assert.equal(match.stats[String(team)].damage, 6);
    assert.equal(match.stats[String(team)].hits, 6);
  }
});

test("simultaneous Nexus destruction is a draw", () => {
  const map = generateMap(1);
  const match = start([], 0, map);
  nexus(map, 0)!.hp = nexus(map, 1)!.hp = 1;
  simulate(match, [], new Map(), [shot(0, 1), shot(1, 0)], 100);
  assert.equal(match.phase, "over");
  assert.equal(nexusWinner(map), undefined);
});

test("rounds stay live past 90 seconds and only schedule a rematch after destruction", () => {
  const match = start([], 0, generateMap(2));
  for (const now of [100, 90_000, 120_000, 600_000, 3_600_000]) {
    simulate(match, [], new Map(), [shot(0, 1)], now);
    assert.equal(match.phase, "live");
    assert.equal(match.restartAt, undefined);
  }
  assert.equal(nexus(match.map, 0)?.hp, 1);
  simulate(match, [], new Map(), [shot(0, 1)], 3_601_000);
  assert.equal(match.phase, "over");
  assert.equal(nexusWinner(match.map), 1);
  assert.equal(match.restartAt, 3_607_000);
});

test("bots aim around a defender to finish the exposed side of a Nexus", () => {
  for (const team of [0, 1] as const) {
    const enemy: Team = team ? 0 : 1;
    const map = generateMap(0);
    const core = nexus(map, enemy)!;
    const bot: Player = { id: "b1", bot: true, name: "Bot", hp: 3, ammo: 3, team,
      x: (core.x + core.width / 2) / arenaWidth, y: 480 / arenaHeight };
    const defender = { ...bot, bot: false, id: "d", team: enemy, y: 570 / arenaHeight };
    const roster: Player[] = [bot, defender];
    const match = start(roster, 0, map);
    core.hp = 1;
    advanceBot(bot, roster, 120000, map);
    assert.ok(bot.aim !== undefined);
    const shots = [fire(bot, 1, 120000)!];
    for (let i = 0; i < 8; i++) simulate(match, roster, new Map(), shots, 120000 + i * tick);
    assert.equal(defender.hp, 3);
    assert.equal(nexusWinner(map), team);
  }
});

test("a flanking bot keeps pushing while shooting at a close defender", () => {
  const map = generateMap(1);
  const bot: Player = { id: "b5", bot: true, name: "Bot", hp: 3, ammo: 3, team: 0,
    x: 580 / arenaWidth, y: 228 / arenaHeight };
  const defender: Player = { ...bot, id: "d", team: 1, x: 655 / arenaWidth };
  advanceBot(bot, [bot, defender], 31_000, map);
  assert.ok(bot.x > 580 / arenaWidth);
  assert.equal(bot.aim, 0);
});
