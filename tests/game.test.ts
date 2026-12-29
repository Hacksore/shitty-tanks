import assert from "node:assert/strict";
import test from "node:test";
import { capture, finish, start } from "../src/worker/game.ts";
import { goal, jailTime, roundTime, type Player, type Team } from "../src/protocol.ts";

function player(id: string, team: Team): Player {
  return { id, team, x: .5, y: .5, windows: false };
}

test("a reverse drag captures multiple rivals, cancels attacks, and allows a rescue", () => {
  const a = player("1", 0), b = player("2", 1), c = player("3", 1), d = player("4", 1);
  const roster = [a, b, c, d];
  const match = start(roster, 0);
  d.x = .9;
  b.anchor = { x: .45, y: .4 };
  a.anchor = { x: .6, y: .6 };
  assert.deepEqual(capture(match, roster, a, 100)?.caught, ["2", "3"]);
  assert.equal(b.anchor, undefined);
  assert.equal(b.jailed, 100 + jailTime);
  d.anchor = { x: .48, y: .48 };
  d.x = d.y = .52;
  a.x = .1;
  assert.deepEqual(capture(match, roster, d, 200)?.saved, ["2", "3"]);
  assert.equal(b.jailed, undefined);
  a.x = .5;
  a.anchor = { x: .6, y: .6 };
  assert.deepEqual(capture(match, [a, b, c], a, 2000)?.caught, []);
  assert.deepEqual(match.score, [4, 2]);
});

test("limits box size, cooldown, jail attacks, expiry and winning score", () => {
  const a = player("1", 0), b = player("2", 1);
  const roster = [a, b];
  const match = start(roster, 0);
  function attempt(now: number, from = .4) {
    a.anchor = { x: from, y: from };
    return capture(match, roster, a, now);
  }
  assert.equal(attempt(1, 0), undefined);
  assert.equal(attempt(roundTime), undefined);
  a.jailed = 10;
  assert.equal(attempt(5), undefined);
  assert.deepEqual(attempt(11)?.caught, ["2"]);
  assert.equal(attempt(12), undefined);
  assert.deepEqual(attempt(jailTime + 100)?.caught, []);
  match.score[0] = goal - 2;
  attempt(12000);
  assert.equal(match.phase, "over");
  assert.equal(match.score[0], goal);
  assert.equal(b.jailed, undefined);
  assert.equal(attempt(15000), undefined);
  const next = start(roster, match.ends);
  assert.deepEqual(next.score, [0, 0]);
  finish(next, roster, next.ends);
  assert.equal(next.phase, "over");
});
