import assert from "node:assert/strict";
import test from "node:test";
import { createStreak, synthesize } from "../src/client/sound.ts";

test("arcade effects have audible samples, silent edges and no clipping", () => {
  for (const effect of ["boost", "deflect", "refill", "hit", "down", "launch", "blast", "fire", "start", "win", "loss", "draw"] as const) {
    const samples = synthesize(effect);
    assert.ok(samples[0] === 0 && samples.at(-1) === 0, effect);
    assert.ok(samples.every(value => Math.abs(value) <= 1), effect);
    assert.ok(samples.some(value => Math.abs(value) > .2), effect);
  }
});

test("personal callouts ignore hits and other players, expire and prioritize wipes", () => {
  const streak = createStreak();
  const kill = { actor: "me", target: "enemy", hp: 0 };
  assert.equal(streak({ ...kill, hp: 1 }, "me", 10), undefined);
  assert.equal(streak({ ...kill, actor: "other", teamWipe: true }, "me", 20), undefined);
  assert.equal(streak(kill, "me", 30), undefined);
  assert.equal(streak(kill, "me", 6030), "double");
  assert.equal(streak(kill, "me", 7000), "triple");
  assert.equal(streak(kill, "me", 7100), undefined);
  assert.equal(streak(kill, "me", 14000), undefined);
  assert.equal(streak({ ...kill, teamWipe: true }, "me", 15000), "wipe");
});
