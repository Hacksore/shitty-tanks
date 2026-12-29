import assert from "node:assert/strict";
import test from "node:test";
import { synthesize } from "../src/client/sound.ts";

test("arcade effects have audible samples, silent edges and no clipping", () => {
  for (const effect of ["boost", "dodge", "refill", "hit", "down", "clash", "start", "win", "loss", "draw"] as const) {
    const samples = synthesize(effect);
    assert.ok(samples[0] === 0 && samples.at(-1) === 0, effect);
    assert.ok(samples.every(value => Math.abs(value) <= 1), effect);
    assert.ok(samples.some(value => Math.abs(value) > .2), effect);
  }
});
