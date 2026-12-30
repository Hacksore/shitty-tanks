import assert from "node:assert/strict";
import test from "node:test";
import { aimPath, arenaWidth, arenaHeight, geometry, obstruction, gateLanes, pickups, type Battlefield, type Player } from "../src/protocol.ts";
import { generateMap, nextGate, openLane, simulate, start } from "../src/worker/game.ts";
import { nextWaypoint } from "../src/worker/pathfinding.ts";

const at = (x: number, y: number) => ({ x: x / arenaWidth, y: y / arenaHeight });

test("the harbor has double the deck area and water excludes tanks, shots and pickups", () => {
  const map = generateMap(0);
  const water = map.walls.filter(w => w.kind === "edge");
  const area = water.reduce((n,w) => n - w.width*w.height, arenaWidth*arenaHeight);
  assert.equal(area, 2*1280*800);
  for (const bounds of Object.values(geometry(map))) {
    assert.equal(obstruction(at(40,280),0,-200/arenaHeight,bounds)?.wall.block.kind, "edge");
    for (const p of pickups) assert.ok(!bounds.some(b => p.x>b.left && p.x<b.right && p.y>b.top && p.y<b.bottom));
  }
});

test("destroying one gate releases its pair and invalidates the cached bot detour", () => {
  const map = generateMap(0);
  const lane = nextGate(map)!;
  const gates = map.walls.filter(w => w.kind === "gate" && w.y+w.height/2 === lane.y);
  const gate = gates[0];
  const shooter: Player = { ...at(gate.x-30,lane.y), id:"p", name:"Player", hp:3, ammo:3, team:0 };
  const goal = at(gate.x+gate.width+30,lane.y);
  const match = start([shooter],0,map);
  assert.notEqual(nextWaypoint(map,shooter,goal), goal);
  for (let i=0; i<4; i++) {
    simulate(match,[shooter],new Map(),[{...shooter,actor:shooter.id,id:i,angle:0}],i*1000);
    assert.equal(gate.hp,3-i);
  }
  assert.deepEqual(gates.map(w=>w.hp), [0,0]);
  assert.equal(nextWaypoint(map,shooter,goal), goal);
  assert.equal(nextGate(map),gateLanes[1]);
  openLane(map,gateLanes[1].y);
  assert.equal(nextGate(map),undefined);
});

test("reflector guide shows the first bank and ends at the next obstacle", () => {
  const map: Battlefield = {index:0, walls:[
    {kind:"reflector", x:500,y:350,width:64,height:100,hp:null},
    {kind:"stone", x:200,y:350,width:64,height:100,hp:null},
  ]};
  const path = aimPath(at(400,400),0,map);
  assert.ok(Math.abs(path.length - 96)<1e-6);
  assert.equal(path.bounce?.angle,Math.PI);
  assert.ok(Math.abs(path.bounce.length - 228)<1e-6);
  assert.equal(aimPath(at(400,400), Math.PI,map).bounce,undefined);
});
