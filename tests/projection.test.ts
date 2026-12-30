import assert from "node:assert/strict";
import test from "node:test";
import { direction, project, unproject, worldKeys, tilt, span } from "../src/client/projection.ts";
import { arenaWidth, arenaHeight, keys } from "../src/protocol.ts";

test("pointer aiming inverts the camera across the arena", () => {
  for (const x of [0, .3, 1]) for (const y of [0, .6, 1]) {
    const p = unproject(project({ x, y }));
    assert.ok(Math.hypot(p.x - x, p.y - y) < 1e-12);
  }
});

test("guide and projectile directions follow the same projected line", () => {
  const a = project({ x: .5, y: .5 });
  for (let angle = -Math.PI; angle < Math.PI; angle += .2) {
    const b = project({ x: .5 + 100 * Math.cos(angle) / arenaWidth, y: .5 + 100 * Math.sin(angle) / arenaHeight });
    const d = direction(angle);
    assert.ok(Math.abs((b.x - a.x) * span - 100 * d.scale * Math.cos(d.angle)) < 1e-10);
    assert.ok(Math.abs((b.y - a.y) * span * tilt - 100 * d.scale * Math.sin(d.angle)) < 1e-10);
  }
});

test("camera-relative movement preserves diagonals and cancels opposite keys", () => {
  const { KeyW: w, KeyA: a, KeyS: s, KeyD: d } = keys;
  assert.deepEqual([w, w|d, d, d|s, s, s|a, a, a|w].map(worldKeys),
    [w|d, d, d|s, s, s|a, a, a|w, w]);
  assert.equal(worldKeys(a|d), 0);
  assert.equal(worldKeys(a|d|w), worldKeys(w));
});
