import assert from "node:assert/strict";
import test from "node:test";
import { Scene } from "three";
import { pickupPlatforms } from "../src/client/scene.ts";
import { pickups } from "../src/protocol.ts";

test("repeated room snapshots preserve the dimmed health pad through other pickups and respawns", () => {
  const scene = new Scene();
  const { pads, sync } = pickupPlatforms(scene);
  const health = { kind: "medkit", x: .3, y: .4 } as const;
  const shield = { kind: "shield", x: .7, y: .6 } as const;
  sync([health, shield]);
  const model = pads[pickups.length].model;
  model.available(false);
  const visible = () => model.group.children.filter(child => child.visible).length;
  const dim = visible();
  sync([{ ...shield }, { ...health }]);
  sync([{ ...health }]);
  assert.equal(pads[pickups.length].model, model);
  assert.equal(visible(), dim);
  model.available(true);
  assert.ok(visible() > dim);
  sync([{ ...health, x: .8 }]);
  assert.equal(model.group.parent, null);
  assert.equal(scene.children.length, pickups.length + 1);
  sync([]);
  assert.equal(scene.children.length, pickups.length);
});
