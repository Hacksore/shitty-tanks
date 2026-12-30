import * as T from "three";
import { arenaWidth as width, arenaHeight as depth, durability, pickups, type Pack, type PickupKind, type Point, type Battlefield, type Block } from "../protocol.ts";
import { span, tilt } from "./projection.ts";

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

function surface() {
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = depth * 2;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(2, 2);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  const floor = new T.Mesh(new T.PlaneGeometry(width, depth), new T.MeshLambertMaterial({ map: texture }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;

  function draw(index: number) {
    const [base, trim] = palettes[index];
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, depth);
    for (let x = 0; x < width; x += 80) {
      for (let y = 0; y < depth; y += 80) {
        ctx.fillStyle = ((x + y) / 80) % 2 ? "#ffffff06" : "#00000008";
        ctx.fillRect(x, y, 80, 80);
        ctx.strokeStyle = "#00000040";
        ctx.strokeRect(x, y, 80, 80);
        ctx.fillStyle = trim + "66";
        ctx.fillRect(x - 3, y - 1, 6, 2);
        ctx.fillRect(x - 1, y - 3, 2, 6);
      }
    }
    ctx.save();
    ctx.translate(width / 2, depth / 2);
    ctx.strokeStyle = trim + "77";
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(0, -depth / 2);
    ctx.lineTo(0, depth / 2);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const r of [85, 95]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const [i, color] of team.entries()) {
      ctx.save();
      ctx.translate(-width / 2, 0);
      const gradient = ctx.createLinearGradient(0, 0, 205, 0);
      gradient.addColorStop(0, color + "55");
      gradient.addColorStop(1, color + "00");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, -depth / 2, 205, depth);
      ctx.fillStyle = color;
      ctx.fillRect(0, -depth / 2, 6, depth);
      for (const side of [-1, 1]) {
        ctx.fillRect(0, side * (depth / 2 - 5), 154, 5);
        for (let j = 0; j < 6; j++) ctx.fillRect(15 + j * 9, side * 375, 4, 12);
      }
      ctx.rotate(-Math.PI / 2);
      ctx.font = "bold 24px monospace";
      ctx.textAlign = "center";
      ctx.fillText(i ? "EMBER BASE" : "VOLT BASE", 0, 40);
      ctx.restore();
      ctx.rotate(Math.PI);
    }
    ctx.restore();
    texture.needsUpdate = true;
  }
  return { floor, draw };
}

function obstacle(block: Block, trim: string) {
  const { kind, width: w, height: d, x, y } = block;
  const group = new T.Group();
  group.position.set(x + w / 2 - width / 2, 0, y + d / 2 - depth / 2);
  const crate = kind === "crate";
  const h = crate ? 24 : kind === "stone" ? 38 : 32;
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
  if (mirror) {
    part(group, paint("#ffffff", false), 14, h + 2, 10, 17, 2, 5);
    part(group, paint("#ffffff", false), 20, h + 2, 4, 5, 2, 17);
  }
  const scars = Array.from({ length: durability[kind] ?? 0 }, (_, i) =>
    part(group, paint("#20181a"), 0, h + 3.5, (i - 1) * 6, w * .56, 1, 3));
  return {
    group,
    update(hp: number | null) {
      group.visible = hp !== 0;
      scars.forEach((scar, i) => scar.visible = i < scars.length - (hp ?? 0));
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
  sun.position.set(-500, 900, -480);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -800, right: 800, top: 800, bottom: -800, far: 2200 });
  sun.shadow.normalBias = .6;
  const ground = surface();
  scene.add(sun, new T.HemisphereLight(0xe5f2ff, 0x9288a8, 1.9), ground.floor);
  part(scene, paint("#101927"), 0, -14, 0, width + 14, 26, depth + 14);
  part(scene, paint("#495d79"), 0, -5, 0, width + 12, 8, depth + 12);
  const walls: ReturnType<typeof obstacle>[] = [];
  new ResizeObserver(() => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(field.clientWidth, field.clientHeight, false);
  }).observe(field);
  return {
    scene,
    tanks: new Set<T.Group>(),
    draw() { renderer.render(scene, camera); },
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
      map.walls.forEach((block, i) => walls[i].update(block.hp));
    },
  };
}
