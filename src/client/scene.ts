import { harbor } from "./harbor.ts";
import * as T from "three";
import { arenaWidth as width, arenaHeight as depth, durability, pickups, type Pack, type PickupKind, type Point, type Battlefield, type Block } from "../protocol.ts";
import { span, tilt, type cameraView } from "./projection.ts";

const team = ["#59baff", "#ffe16b"];
const palettes = [
  ["#243249", "#8097b2"], ["#194560", "#87dbef"],
  ["#58392b", "#e8b77c"], ["#321e4b", "#da87fa"],
];
const cube = new T.BoxGeometry();
const cylinder = new T.CylinderGeometry(.5, .5, 1, 12);
const paints = new Map<string, T.Material>();
function paint(color: string, lit = true) {
  const key = color + lit;
  let material = paints.get(key);
  if (!material) {
    material = lit ? new T.MeshLambertMaterial({ color }) : new T.MeshBasicMaterial({ color });
    paints.set(key, material);
  }
  return material;
}

function part(parent: T.Object3D, material: T.Material, x: number, y: number, z: number,
              w: number, h: number, d: number, shape: T.BufferGeometry = cube) {
  const mesh = new T.Mesh(shape, material);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

const gem = new T.OctahedronGeometry(1);
const orbit = new T.TorusGeometry(1, .035, 6, 32);
const reduced = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)");

function nexusModel(group: T.Group, side: number) {
  const energy = paint(team[side], false);
  const armor = paint("#374865");
  const dark = paint("#162035");
  const white = paint("#e0ffff", false);
  part(group, dark, 0, 5, 0, 112, 10, 112, cylinder);
  part(group, energy, 0, 11, 0, 100, 3, 100, cylinder);
  part(group, armor, 0, 16, 0, 95, 8, 95, cylinder);
  part(group, dark, 0, 21, 0, 76, 4, 76, cylinder);
  const crystalPaint = paint(team[side]);
  const crystal = part(group, crystalPaint, 0, 64, 0, 25, 38, 25, gem);
  const halo = part(group, energy, 0, 58, 0, 32, 32, 32, orbit);
  halo.rotation.x = Math.PI / 2;
  const cells = Array.from({ length: durability.nexus }, (_, i) => {
    const a = i * Math.PI / 3;
    const x = 46 * Math.sin(a), z = 46 * Math.cos(a);
    part(group, armor, x, 21, z, 17, 27, 12).rotation.y = a;
    const cap = part(group, energy, x, 36, z, 15, 4, 10);
    cap.rotation.y = a;
    return cap;
  });
  let hitUntil = 0;
  let health = durability.nexus;
  return {
    group,
    update(hp: number | null, reset: boolean) {
      if (hp === null) return;
      if (!reset && hp < health) hitUntil = performance.now() + 150;
      health = hp;
      cells.forEach((cell, i) => cell.material = i < hp ? energy : dark);
      crystal.visible = halo.visible = hp > 0;
    },
    animate(now: number) {
      crystal.material = now < hitUntil ? white : crystalPaint;
      if (reduced && reduced.matches) return;
      crystal.rotation.y = now / 1300;
      crystal.position.y = 66 + Math.sin(now / 420) * 4;
      halo.position.y = crystal.position.y;
    },
  };
}

// The two industrial islands block the middle and frame the rocket crossing.
function coolingPlant(group: T.Group, w: number, d: number, trim: string) {
  const steel = paint("#35465d"), dark = paint("#152438"), edge = paint(trim);
  part(group, steel, 0, 14, 0, w, 28, d);
  part(group, edge, 0, 28, 0, w, 4, d);
  part(group, dark, 0, 31, 0, w-10, 3, d-10);
  const fans = [-1, 1].map(side => {
    const z = side * 89;
    part(group, steel, 0, 34, z, 159, 5, 159, cylinder);
    part(group, dark, 0, 37, z, 142, 3, 142, cylinder);
    const rotor = new T.Group();
    rotor.position.set(0, 40, z);
    group.add(rotor);
    for (let i = 0; i < 4; i++) {
      part(rotor, steel, 0, 0, 0, 130, 2, 16).rotation.y = i * Math.PI / 4;
    }
    part(rotor, edge, 0, 3, 0, 35, 6, 35, cylinder);
    for (const x of [99, 122]) {
      part(group, steel, side*x, 38, 0, 15, 15, d-32);
      for (const y of [-144,0,144]) part(group, edge, side*x, 39, y, 18, 18, 10);
    }
    return rotor;
  });
  return { group, update() {}, animate(now: number) {
    if (reduced && reduced.matches) return;
    fans[0].rotation.y = now / 2100;
    fans[1].rotation.y = -now / 2100;
  } };
}

function obstacle(block: Block, trim: string) {
  const { kind, width: w, height: d, x, y } = block;
  const group = new T.Group();
  group.position.set(x + w / 2 - width / 2, 0, y + d / 2 - depth / 2);
  if (kind === "nexus") return nexusModel(group, block.team!);
  if (kind === "divider") return coolingPlant(group, w, d, trim);
  if (kind === "edge") return { group, update() {}, animate() {} };
  const crate = kind === "crate";
  const h = kind === "gate" ? 54 : crate ? 24 : kind === "stone" ? 38 : 32;
  const mirror = kind === "reflector";
  const frame = mirror ? paint("#d4a7ff", false) : paint(crate ? "#e3a35b" : trim);
  const core = paint(mirror ? "#722ece" : crate ? "#884326" : "#35445d");
  part(group, core, 0, h / 2, 0, w, h, d);
  part(group, frame, 0, h - 3, 0, w + 1, 5, d + 1);
  part(group, kind === "stone" ? frame : core, 0, h, 0, w - 7, 3, d - 7);
  for (const side of [-1, 1]) {
    if (mirror) {
      const white = paint("#ffffff", false);
      part(group, white, side * 10, h + 2, 0, 32, 2, 5).rotation.y = -side * Math.PI / 4;
      part(group, frame, 0, h / 2, side * d / 2, w, 4, 1);
      part(group, frame, side * w / 2, h / 2, 0, 1, 4, d);
    } else if (crate) {
      part(group, frame, 0, h + 2, 0, Math.hypot(w, d) - 10, 2, 4).rotation.y = side * Math.atan2(d, w);
    } else if (kind === "bastion") {
      part(group, paint(team[Number(x > width / 2)], false), side * (w / 2 - 6), h + 2, 0, 4, 2, d - 10);
    } else if (kind === "reinforced") {
      part(group, frame, side * w * .3, h / 2, 0, 6, h + 6, d + 2);
    }
    part(group, frame, -w / 2, h / 2, side * (d / 2 - 4), 2, h, 5);
    part(group, frame, side * (w / 2 - 4), h / 2, d / 2, 5, h, 2);
  }
  if (kind === "gate") {
    for (const side of [-1,1]) {
      part(group, paint("#e87525"), 0,h/2,side*(d/2-6),w+6,h+9,14);
      part(group, paint("#ffdb77",false), 0,h+5,side*(d/2-6),w-8,3,7);
    }
    for (let i=-2;i<=2;i++) {
      part(group,paint("#ffac40",false),0,h+2,i*17,44,2,7).rotation.y = -.4;
    }
  }
  if (mirror) {
    part(group, paint("#ffffff", false), 14, h + 2, 10, 17, 2, 5);
    part(group, paint("#ffffff", false), 20, h + 2, 4, 5, 2, 17);
  }
  const scars = Array.from({ length: durability[kind] ?? 0 }, (_, i) =>
    part(group, paint("#20181a"), 0, h + 3.5, (i - 1) * 6, w * .56, 1, 3));
  const rubble = new T.Group();
  group.add(rubble);
  rubble.visible = false;
  const pieces = group.children.filter(c => c !== rubble);
  const fragments: T.Mesh[] = [];
  if (block.hp !== null) {
    part(rubble, paint("#202937"),0,.3,0,w,.5,d,cylinder);
    if (kind === "gate") {
      for (const side of [-1,1]) {
        part(rubble,paint("#86fbd1",false),0,1,side*(d/2-7),w-8,1,4);
      }
    }
    for (let i=0;i<12;i++) {
      const angle=i*2.4;
      const fragment=part(rubble, i%3 ? core : frame, Math.cos(angle)*w*.44,1,
        Math.sin(angle)*d*.44, 7+i%4*2, 2, 6);
      fragment.rotation.y=angle;
      fragments.push(fragment);
    }
  }
  let destroyed = false;
  let fall = 0;
  return {
    group,
    update(hp: number | null, reset: boolean) {
      if (hp === 0 && !destroyed) {
        destroyed = true;
        pieces.forEach(piece => piece.visible = false);
        rubble.visible = true;
        if (!reset && !matchMedia("(prefers-reduced-motion: reduce)").matches) fall = performance.now();
      }
      if (!destroyed) scars.forEach((scar, i) => scar.visible = i < scars.length - (hp ?? 0));
    },
    animate(now: number) {
      if (!fall) return;
      // Fragments fly outward, settle and remain as traversable wreckage.
      fragments.forEach((piece, i) => {
        const t = Math.min(1,(now-fall)/(480+i*22));
        piece.position.y = 1 + (h + 18 * (i%3)) * 4*t*(1-t);
        piece.rotation.x = Math.PI * 2 * t;
        piece.scale.y = 2 + (1-t)*7;
      });
      if (now-fall > 760) fall = 0;
    },
  };
}

// Cut the symbols into solid relief, facing the camera along the floor plane.
function emblem(points: number[][]) {
  const shape = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)));
  return new T.ExtrudeGeometry(shape, { depth: 1.5, bevelThickness: .4, bevelSize: .5, bevelSegments: 1 })
    .rotateX(-Math.PI / 2);
}

const symbols = {
  medkit: emblem([[-5,15],[5,15],[5,5],[14,5],[14,-5],[5,-5],[5,-15],[-5,-15],[-5,-5],[-14,-5],[-14,5],[-5,5]]),
  shield: emblem([[0,16],[13,11],[11,-4],[7,-11],[0,-17],[-7,-11],[-11,-4],[-13,11]]),
  heavy: emblem([[0,18],[6,10],[6,-3],[12,-10],[12,-15],[4,-11],[3,-16],[-3,-16],[-4,-11],[-12,-15],[-12,-10],[-6,-3],[-6,10]]),
  boost: emblem([[-2,17],[12,17],[3,4],[13,4],[-9,-18],[-4,-3],[-13,-3]]),
};
const padColors = {
  medkit: ["#ff6385", "#a42145"],
  shield: ["#71edff", "#0879ad"],
  heavy: ["#ffac28", "#b63c09"],
  boost: ["#74ffba", "#137353"],
};
const skirt = new T.CylinderGeometry(.46, .5, 1, 12);
const lightRing = new T.RingGeometry(23, 26, 12);
const halo = new T.RingGeometry(27, 44, 24);
const intensity = [];
const vertices = halo.getAttribute("position");
for (let i = 0; i < vertices.count; i++) {
  const glow = Math.hypot(vertices.getX(i), vertices.getY(i)) < 30 ? .52 : 0;
  intensity.push(glow, glow, glow);
}
halo.setAttribute("color", new T.Float32BufferAttribute(intensity, 3));
const glows = new Map<string, T.MeshBasicMaterial>();
const shieldFacet = emblem([[0,11],[8,8],[7,-3],[4,-8],[0,-11]]);

export function pickupPlatforms(scene: T.Scene) {
  const pads: { point: Point; model: ReturnType<typeof pickupPad>; slot?: number }[] = [];
  function add(point: Point, kind: PickupKind, slot?: number) {
    const model = pickupPad(scene, kind);
    model.place(point);
    pads.push({ point, model, slot });
  }
  pickups.forEach((point, i) => add(point, point.kind, i));

  // Pack positions are fixed until collection. Snapshots may repeat or reorder them.
  function sync(points: Pack[]) {
    const matches = (pad: typeof pads[number], point: Pack) =>
      pad.model.kind === point.kind && pad.point.x === point.x && pad.point.y === point.y;
    for (let i = pads.length - 1; i >= pickups.length; i--) {
      if (points.some(point => matches(pads[i], point))) continue;
      scene.remove(pads[i].model.group);
      pads.splice(i, 1);
    }
    for (const point of points) {
      if (!pads.some(pad => matches(pad, point))) add(point, point.kind);
    }
  }
  return { pads, sync };
}

function pickupPad(scene: T.Scene, kind: PickupKind) {
  const group = new T.Group();
  scene.add(group);
  group.rotation.y = -Math.PI / 4;
  if (kind === "heavy") group.scale.set(1.3, 1, 1.3);
  const [accent, enamel] = padColors[kind];
  const light = paint(accent, false);
  const metal = paint("#475b72");
  if (!glows.has(accent)) glows.set(accent, new T.MeshBasicMaterial({
    color: accent, transparent: true, vertexColors: true, blending: T.AdditiveBlending, depthWrite: false,
  }));
  const glow = new T.Mesh(halo, glows.get(accent));
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = .6;
  group.add(glow);
  part(group, paint("#101926"), 0, 1.5, 0, 60, 3, 60, skirt);
  const band = part(group, light, 0, 4, 0, 55, 2, 55, cylinder);
  part(group, metal, 0, 5.5, 0, 56, 2, 56, skirt);
  part(group, paint("#0d1625"), 0, 6.7, 0, 48, 1, 48, cylinder);
  part(group, paint(enamel), 0, 7.4, 0, 42, 1, 42, cylinder);
  const rim = new T.Mesh(lightRing, light);
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 6.7;
  group.add(rim);
  const symbol = new T.Mesh(symbols[kind], paint("#ffffff", false));
  symbol.position.y = 8.2;
  group.add(symbol);
  if (kind === "heavy") {
    symbol.rotation.y = -Math.PI / 4;
    part(group, paint("#a32d0c", false), 3, 10.4, -3, 6, 1, 6, cylinder);
  }
  if (kind === "shield") {
    // A darker facet makes the shield distinct from the circular inset.
    const facet = new T.Mesh(shieldFacet, paint("#48c8ff", false));
    facet.position.y = 8.4;
    group.add(facet);
  }
  let lit = true;
  return {
    group, kind,
    place(point: Point) {
      group.position.set((point.x - .5) * width, 0, (point.y - .5) * depth);
    },
    available(ready: boolean) {
      if (lit === ready) return;
      lit = ready;
      band.material = ready ? light : metal;
      glow.visible = rim.visible = ready;
      symbol.material = ready ? paint("#ffffff", false) : paint("#bed1df", false);
    },
  };
}

const ring = new T.RingGeometry(24, 26, 48);
export function tankModel(local: boolean) {
  const root = new T.Group(), hull = new T.Group(), turret = new T.Group();
  root.add(hull, turret);
  const color = new T.MeshLambertMaterial();
  const dark = paint("#101b2a");
  const rim = paint("#64768c");
  for (const side of [-1, 1]) {
    part(hull, dark, 0, 6, side * 14, 40, 12, 9);
    for (let x = -16; x <= 16; x += 8) part(hull, rim, x, 8, side * 14, 4, 10, 10);
    part(hull, paint("#ffffff", false), 19, 10, side * 8, 3, 4, 4);
  }
  part(hull, color, 0, 9, 0, 38, 10, 24);
  part(turret, dark, 0, 15, 0, 24, 5, 24, cylinder);
  part(turret, color, 0, 19, 0, 21, 7, 21, cylinder);
  part(turret, dark, -2, 23, 0, 11, 2, 11, cylinder);
  part(turret, color, 19, 18, 0, 24, 6, 6);
  part(turret, dark, 30, 18, 0, 7, 9, 9);
  const launcher = new T.Group();
  turret.add(launcher);
  launcher.visible = false;
  part(launcher, paint("#ff810c"), 24, 18, 0, 26, 13, 13);
  part(launcher, paint("#ffdf58", false), 32, 18, 0, 6, 15, 15);
  part(launcher, dark, 38, 18, 0, 4, 11, 11);
  part(launcher, paint("#fff292", false), 40, 18, 0, 1, 7, 7);
  if (local) {
    const marker = new T.Mesh(ring, paint("#ffffff", false));
    marker.rotation.x = -Math.PI / 2;
    marker.position.y = .5;
    root.add(marker);
  }
  return { root, hull, turret, launcher, color, team(i: number) {
    color.color.set(local ? (i ? "#ff903d" : "#ed8aff") : team[i]);
  }};
}

export function createScene(field: HTMLElement) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  field.prepend(renderer.domElement);
  const scene = new T.Scene();
  const half = span / 2;
  const camera = new T.OrthographicCamera(-half, half, half * tilt, -half * tilt, 1, 5000);
  camera.position.set(-1200, 1200, 1200);
  camera.lookAt(0, 0, 0);
  const sun = new T.DirectionalLight(0xfff4e5, 2.25);
  sun.position.set(-800, 1450, -780);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -1150, right: 1150, top: 1150, bottom: -1150, far: 3200 });
  sun.shadow.normalBias = .6;
  const ground = harbor();
  let openLanes = 0;
  scene.add(sun, new T.HemisphereLight(0xe5f2ff, 0x9288a8, 1.9), ground.root);
  const walls: ReturnType<typeof obstacle>[] = [];
  new ResizeObserver(() => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(field.clientWidth, field.clientHeight, false);
  }).observe(field);
  return {
    scene,
    tanks: new Set<T.Group>(),
    draw(view: ReturnType<typeof cameraView>) {
      camera.setViewOffset(1, 1, view.x, view.y, view.size, view.size);
      const now = performance.now();
      ground.animate(now, openLanes);
      for (const wall of walls) wall.animate(now);
      renderer.render(scene, camera);
    },
    map(map: Battlefield, reset: boolean) {
      if (reset) {
        ground.draw(map.index);
        for (const wall of walls) scene.remove(wall.group);
        walls.length = 0;
        for (const block of map.walls) {
          const wall = obstacle(block, palettes[map.index][1]);
          walls.push(wall);
          scene.add(wall.group);
        }
      }
      openLanes = map.walls.filter(w => w.kind === "gate" && w.hp === 0).length / 2;
      map.walls.forEach((block, i) => walls[i].update(block.hp, reset));
    },
  };
}
