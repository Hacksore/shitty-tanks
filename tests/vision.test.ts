import test from "node:test";
import assert from "node:assert/strict";
import { arenaWidth, visionRadius, type Player, type Battlefield, type Update } from "../src/protocol.ts";
import { start } from "../src/worker/game.ts";
import { teamView, teamVision } from "../src/worker/vision.ts";

function tank(id: string, x: number, team: 0 | 1): Player {
  return { id, name: id, team, x: x / arenaWidth, y: .5, hp: 3, ammo: 3 };
}

test("team vision stops at cover and updates when a gate opens or a scout dies", () => {
  const map: Battlefield = { index: 0, walls: [{ x: 730, y: 600, width: 60, height: 80, kind: "gate", hp: 4 }] };
  const scout = tank("scout", 600, 0);
  const enemy = tank("enemy", 900, 1);
  const sees = teamVision(0, [tank("me", 100, 0), scout, enemy], map);
  assert.equal(sees(enemy), false);
  map.walls[0].hp = 0;
  assert.equal(sees(enemy), true);
  assert.equal(sees(tank("far", 600 + visionRadius + 1, 1)), false);
  scout.dead = true;
  assert.equal(teamVision(0, [scout, enemy], map)(enemy), false);
});

test("moving scouts reveal stationary opponents without exposing them outside vision", () => {
  const scout = tank("scout", 100, 0), enemy = tank("enemy", 900, 1);
  const roster = [scout, enemy];
  const match = start(roster, 0);
  enemy.shield = true;
  const move: Update = {type: "move", now: 0, players: [scout], missiles: [
    {id: 1, actor: enemy.id, team: 1, name: enemy.name, angle: 0, x: enemy.x, y: enemy.y},
  ]};
  function packet() {
    const view = teamView(move, 0, match, roster);
    assert.equal(view.type, "move");
    return view;
  }
  assert.equal(packet().players[1].concealed, true);
  assert.equal(packet().players[1].shield, undefined);
  assert.equal(packet().missiles?.length, 0);
  scout.x = 600 / arenaWidth;
  assert.equal(packet().players[1], enemy);
  assert.equal(packet().missiles?.length, 1);
  scout.x = 100 / arenaWidth;
  assert.equal(packet().players[1].x, 0);
  assert.equal(teamView(move, undefined, match, roster), move);
  match.phase = "over";
  assert.equal(teamView(move, 0, match, roster), move);
});
