import { createScene, pickupPlatforms } from "./scene";
import { outline } from "./harbor";
import { cameraView, direction, project, span, tilt, rise, fireHeight } from "./projection";
import { durability, nexus, nexusWinner, geometry, obstruction, sees, visionRadius, blastRadius, maxHp, canCollect, ammoAt, magazineSize, reloadTime, arenaWidth, arenaHeight, maps, type Battlefield, type Point, heading, aimPath, gateLanes, type Play, cooldown, type Missile, boosting, rechargeTime, teams, type Match, type Player, type Team } from "../protocol";
import { createTank } from "./cursor";

export const get = (id: string) => document.getElementById(id)!;
export function write(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text;
}
export function log(text: string, team?: Team) {
  const line = document.createElement("div");
  if (team !== undefined) line.dataset.team = String(team);
  line.textContent = text;
  const feed = get("feed");
  feed.append(line);
  if (feed.childElementCount > 6) feed.firstElementChild!.remove();
}

function layer(name: string) {
  const node = document.createElement("div");
  node.className = name;
  overlay.append(node);
  return node;
}

let terrain: Battlefield | undefined;
const world = createScene(get("field"));
const plates = new Set<{ tag: HTMLElement; plate: HTMLElement; center: Point; local: boolean }>();

const overlay = get("overlay");
let view = cameraView();

export function follow(me: Player | undefined, over: boolean) {
  const focus = me && !me.dead && !me.spectating && !over
    ? [...plates].find(p => p.local && !p.tag.hidden)?.center : undefined;
  const next = cameraView(focus);
  if (next.size !== view.size) {
    overlay.style.width = overlay.style.height = 100 / next.size + "%";
  }
  if (next.x !== view.x || next.y !== view.y) {
    overlay.style.transform = `translate(${-next.x * 100}%, ${-next.y * 100}%)`;
  }
  view = next;
}

const mini = get("minimap") as HTMLCanvasElement;
const radar = mini.getContext("2d")!;
const deck = new Path2D();
for (const [x, y] of outline) {
  const p = project({ x: x / arenaWidth, y: y / arenaHeight }, 0);
  deck.lineTo(p.x * mini.width, p.y * mini.height);
}
deck.closePath();

function paintMinimap(me?: Player) {
  mini.hidden = !me || fog.hidden || view.size === 1;
  if (!me || mini.hidden) return;
  const { width, height } = mini;
  radar.clearRect(0, 0, width, height);
  radar.save();
  radar.clip(deck);
  radar.fillStyle = "#14263c";
  radar.fillRect(0, 0, width, height);
  radar.drawImage(miniLight.canvas, 0, 0, width, height);
  for (const wall of terrain?.walls ?? []) {
    if (wall.kind !== "divider" && wall.kind !== "nexus") continue;
    radar.beginPath();
    for (const [dx, dy] of [[0,0], [1,0], [1,1], [0,1]]) {
      const p = project({ x: (wall.x + dx * wall.width) / arenaWidth,
        y: (wall.y + dy * wall.height) / arenaHeight }, 0);
      radar.lineTo(p.x * width, p.y * height);
    }
    radar.closePath();
    radar.fillStyle = wall.kind === "divider" ? "#081525" : wall.team ? "#ffe16b" : "#59baff";
    radar.fill();
    radar.strokeStyle = wall.kind === "divider" ? "#45647c" : "#ffffff";
    radar.lineWidth = 2;
    radar.stroke();
  }
  radar.restore();
  radar.lineWidth = 2;
  radar.strokeStyle = "#648ba2";
  radar.stroke(deck);
  radar.strokeStyle = "#ffffffad";
  radar.strokeRect(view.x * width, view.y * height, view.size * width, view.size * height);

  // Use the same server-filtered markers as the main view. Never retain a
  // last-known position when an enemy disappears behind cover.
  const markers = [...plates].filter(p => !p.tag.hidden).sort((a,b) => Number(a.local) - Number(b.local));
  for (const { tag, center, local } of markers) {
    const p = project(center);
    radar.beginPath();
    radar.arc(p.x * width, p.y * height, local ? 12 : 8, 0, Math.PI * 2);
    radar.fillStyle = local ? "#fff" : tag.dataset.team === String(me.team) ? "#4ccaff" : "#ff5c61";
    radar.fill();
    radar.lineWidth = 3;
    radar.strokeStyle = "#07111e";
    radar.stroke();
  }
}

function healthBar(max: number, label = "") {
  const node = document.createElement("div");
  node.className = "health";
  const segments = Array.from({ length: max }, () => document.createElement("i"));
  node.append(...segments);
  return {
    node,
    update(hp: number) {
      if (node.dataset.hp === String(hp)) return;
      node.dataset.hp = String(hp);
      node.setAttribute("aria-label", `${label}${hp} of ${max} HP`);
      segments.forEach((segment, i) => segment.classList.toggle("filled", i < hp));
    },
  };
}

const nexusBars = ([0, 1] as const).map(team => {
  const bar = healthBar(durability.nexus, teams[team] + " Nexus ");
  bar.node.classList.add("nexusHealth");
  bar.node.dataset.team = String(team);
  bar.node.setAttribute("role", "img");
  bar.node.hidden = true;
  overlay.append(bar.node);
  return { ...bar, team };
});

function layoutNameplates() {
  const field = overlay;
  const width = field.clientWidth, height = field.clientHeight;
  const gap = width * .0225;
  const topEdge = view.y * height, bottomEdge = (view.y + view.size) * height;
  // Measure together, then place the local label first and resolve nearby pairs.
  const tanks = [...plates].filter(p => !p.tag.hidden).map(({ tag, plate, center, local }) => {
    const point = project(center);
    const w = plate.offsetWidth, h = plate.offsetHeight;
    const x = point.x * width, y = point.y * height;
    return { tag, local, x, y, w, h, left: Math.max(3, Math.min(width - w - 3, x - w / 2)) };
  }).sort((a, b) => Number(b.local) - Number(a.local) || a.y - b.y);
  const occupied = tanks.map(t => ({ left: t.x - gap, right: t.x + gap, top: t.y - gap, bottom: t.y + gap }));
  for (const { node } of nexusBars) {
    if (node.hidden) continue;
    const bottom = node.offsetTop;
    const left = node.offsetLeft - node.offsetWidth / 2;
    occupied.push({ left, right: left + node.offsetWidth, top: bottom - node.offsetHeight, bottom });
  }
  for (const t of tanks) {
    const right = t.left + t.w;
    const above = t.y - gap - t.h, below = t.y + gap;
    function penalty(top: number) {
      let score = top < topEdge || top + t.h > bottomEdge ? 10000 : 0;
      for (const r of occupied) {
        const dx = Math.min(right, r.right) - Math.max(t.left, r.left);
        const dy = Math.min(top + t.h, r.bottom) - Math.max(top, r.top);
        if (dx > 0 && dy > 0) score += dx * dy;
      }
      return score;
    }
    // A small bias toward the previous side prevents flicker at close range.
    const wasBelow = t.tag.classList.contains("below");
    const flip = penalty(above) > penalty(below) + (wasBelow ? 10 : 100);
    t.tag.classList.toggle("below", flip);
    const top = flip ? below : above;
    occupied.push({ left: t.left, right, top, bottom: top + t.h });
  }
}

// Draw in deck coordinates, then project once into the isometric camera.
const fog = document.createElement("canvas");
fog.width = fog.height = span / 6;
fog.id = "fog";
fog.setAttribute("aria-hidden", "true");
overlay.append(fog);
const mask = fog.getContext("2d")!;
// Blur the combined team light in world units before cutting it out of the
// deck. This keeps the shoreline crisp and avoids seams between teammates.
function lightBuffer(size = fog.width) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  return canvas.getContext("2d")!;
}
const target = lightBuffer();
const light = lightBuffer();
// Soften the shared vision mask at minimap scale. On browsers without canvas
// filters, downsample further and let interpolation smooth the enlarged mask.
const miniLight = lightBuffer("filter" in mask ? 64 : 14);
miniLight.imageSmoothingQuality = "high";
function updateMiniLight() {
  const size = miniLight.canvas.width;
  miniLight.clearRect(0, 0, size, size);
  miniLight.save();
  miniLight.filter = "blur(3px)";
  miniLight.drawImage(light.canvas, 0, 0, size, size);
  miniLight.restore();
  miniLight.save();
  miniLight.globalCompositeOperation = "source-in";
  miniLight.fillStyle = "#719eb8";
  miniLight.fillRect(0, 0, size, size);
  miniLight.restore();
}

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
if (!("filter" in mask)) fog.className = "soft";
const rays = Array.from({ length: 160 }, (_, i) => {
  const angle = i * Math.PI / 80;
  return { x: Math.cos(angle) * visionRadius, y: Math.sin(angle) * visionRadius };
});
let lastVision = "";
let lastFrame = 0;
let changedAt = 0;
let scouts: Point[] = [];

function deckCoordinates(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.translate(fog.width / 2, fog.height / 2);
  ctx.scale(fog.width / span, fog.height / span);
  ctx.rotate(-Math.PI / 4);
  ctx.translate(-arenaWidth / 2, -arenaHeight / 2);
}

function traceLight(map: Battlefield) {
  target.clearRect(0, 0, fog.width, fog.height);
  deckCoordinates(target);
  const bounds = geometry(map).missileWalls;
  for (const p of scouts) {
    const x = p.x * arenaWidth, y = p.y * arenaHeight;
    target.beginPath();
    for (const ray of rays) {
      const t = obstruction(p, ray.x / arenaWidth, ray.y / arenaHeight, bounds)?.at ?? 1;
      target.lineTo(x + ray.x * t, y + ray.y * t);
    }
    target.closePath();
    const falloff = target.createRadialGradient(x, y, visionRadius * .63, x, y, visionRadius);
    falloff.addColorStop(0, "#000");
    falloff.addColorStop(.25, "rgba(0,0,0,.89)");
    falloff.addColorStop(.75, "rgba(0,0,0,.11)");
    falloff.addColorStop(1, "#0000");
    target.fillStyle = falloff;
    target.fill();
  }
  target.restore();
}

function paintFog(me: Player | undefined, over: boolean) {
  fog.hidden = !me || !!me.spectating || over || !terrain;
  if (fog.hidden || !terrain || !me) {
    lastFrame = 0;
    return;
  }
  scouts = [];
  for (const plate of plates) {
    if (!plate.tag.hidden && plate.tag.dataset.team === String(me.team)) scouts.push(plate.center);
  }
  const key = scouts.map(p => Math.round(p.x * arenaWidth) + "," + Math.round(p.y * arenaHeight)).join(";");
  const now = performance.now();
  if (!lastFrame || key !== lastVision) {
    traceLight(terrain);
    lastVision = key;
    changedAt = now;
  } else if (lastFrame >= changedAt + 320) {
    lastFrame = now;
    return;
  }

  // Crossfade alpha masks without leaving a trail when a tank stops moving.
  const snap = !lastFrame || now - changedAt >= 320 || reducedMotion.matches;
  const blend = snap ? 1 : 1 - Math.exp(-(now - lastFrame) / 65);
  lastFrame = now;
  light.globalAlpha = blend;
  light.globalCompositeOperation = "destination-out";
  light.fillRect(0, 0, fog.width, fog.height);
  light.globalCompositeOperation = "lighter";
  light.drawImage(target.canvas, 0, 0);
  if (view.size < 1) updateMiniLight();

  mask.clearRect(0, 0, fog.width, fog.height);
  deckCoordinates(mask);
  mask.fillStyle = "#071329";
  mask.fillRect(0, 0, arenaWidth, arenaHeight);
  for (const wall of terrain.walls) {
    if (wall.kind === "edge") mask.clearRect(wall.x, wall.y, wall.width, wall.height);
  }
  mask.restore();
  mask.save();
  mask.globalCompositeOperation = "destination-out";
  mask.filter = "blur(5px)";
  mask.drawImage(light.canvas, 0, 0);
  mask.restore();
  // Light just the elevated crystals. Scouts still determine all visibility.
  for (const wall of terrain.walls) {
    if (wall.kind !== "nexus") continue;
    const p = project({ x: (wall.x + wall.width / 2) / arenaWidth, y: .5 }, 60);
    const radius = 105 * fog.width / span;
    mask.save();
    mask.globalCompositeOperation = "destination-out";
    mask.translate(p.x * fog.width, p.y * fog.height);
    const glow = mask.createRadialGradient(0, 0, radius * .45, 0, 0, radius);
    glow.addColorStop(0, "#000");
    glow.addColorStop(1, "#0000");
    mask.fillStyle = glow;
    mask.fillRect(-radius, -radius, radius * 2, radius * 2);
    mask.restore();
  }
}

export function drawScene(me: Player | undefined, returns: number[], now: number, over: boolean, pointer?: Point) {
  paintFog(me, over);
  // Resolve lighting for new pads and player changes before their first visible frame.
  if (me) paintPads(me, returns, now, over, pointer);
  // Compress the platform under the treads using interpolated tank positions.
  for (const { model: { group } } of pads) {
    if (!group.visible) continue;
    let distance = 64;
    for (const tank of world.tanks) {
      if (tank.visible) distance = Math.min(distance, group.position.distanceTo(tank.position));
    }
    group.scale.y = Math.max(.2, (distance - 39) / 25);
  }
  layoutNameplates();
  paintMinimap(me);
  world.draw(view);
}

function place(node: HTMLElement, point: Point, height = fireHeight) {
  const screen = project(point, height);
  node.style.left = screen.x * 100 + "%";
  node.style.top = screen.y * 100 + "%";
}
export function renderMap(map: Battlefield, reset: boolean) {
  const { name, theme } = maps[map.index];
  for (const bar of nexusBars) {
    const core = nexus(map, bar.team);
    bar.node.hidden = !core?.hp;
    if (!core) continue;
    const center = { x: (core.x + core.width / 2) / arenaWidth, y: (core.y + core.height / 2) / arenaHeight };
    place(bar.node, center, 122);
    bar.update(core.hp ?? 0);
    if (!reset && terrain && core.hp === 0 && nexus(terrain, bar.team)?.hp) heavyImpact(center);
  }
  if (reset) {
    document.body.dataset.theme = theme;
    write(get("mapName"), name);
    get("field").querySelectorAll(".burst").forEach(node => node.remove());
    get("combat").replaceChildren();
    get("incoming").textContent = "";
  }
  if (reset) lastFrame = 0;
  lastVision = "reset";
  terrain = map;
  world.map(map, reset);
}

let incomingTimer = 0;
export function announceDeath(event: Play, victim: Player, me: Player, shooterBot: boolean) {
  if (shooterBot && victim.bot) return;
  const row = document.createElement("div");
  function label(id: string, name: string, team: Team) {
    const node = document.createElement("b");
    node.dataset.team = String(id === me.id ? me.team : team);
    node.classList.toggle("self", id === me.id);
    node.classList.toggle("bot", !!(id === victim.id ? victim.bot : shooterBot));
    node.textContent = name;
    return node;
  }
  const action = " eliminated ";
  row.append(label(event.actor, event.name, event.team), action, label(victim.id, victim.name, victim.team));
  const feed = get("combat");
  feed.prepend(row);
  if (feed.childElementCount > 5) feed.lastElementChild!.remove();
  window.setTimeout(() => row.remove(), 4200);
  if (victim.id !== me.id) return;
  const notice = get("incoming");
  clearTimeout(incomingTimer);
  const title = document.createElement("strong");
  title.textContent = "Eliminated";
  notice.replaceChildren(title, "by ", label(event.actor, event.name, event.team));
  incomingTimer = window.setTimeout(() => notice.replaceChildren(), 1700);
}

const padInfo = {
  medkit: ["Health full", "Restore 1 HP"],
  shield: ["Shield already active", "Block one missile"],
  heavy: ["Heavy rocket already loaded", "Heavy rocket · One lethal shot + splash"],
  boost: ["Boost full", "Refill boost"],
};
const { pads, sync: renderPacks } = pickupPlatforms(world.scene);
export { renderPacks };

const nearby = get("pickupStatus");
function distance(a: Point, b: Point) {
  return Math.hypot((a.x - b.x) * arenaWidth, (a.y - b.y) * arenaHeight);
}

function paintPads(me: Player, returns: number[], now: number, over: boolean, pointer?: Point) {
  const playing = !over && !me.dead && !me.spectating;
  let closest = 76;
  let message = "";
  let hovered = "";
  for (const { point, model, slot } of pads) {
    model.group.visible = !over && (fog.hidden || scouts.some(p => sees(p, point, terrain!))) && (slot === undefined || !(returns[slot] > now));
    if (!model.group.visible) continue;
    const ready = !playing || canCollect(me, model.kind, now);
    model.available(ready);
    if (!playing) continue;
    const label = padInfo[model.kind][ready ? 1 : 0];
    const range = distance(me, point);
    if (range < closest) {
      closest = range;
      message = label;
    }
    if (pointer && distance(pointer, point) < 33) hovered = label;
  }
  if (pointer && !over && terrain) {
    for (const wall of terrain.walls) {
      if (wall.kind === "nexus" && wall.team !== undefined) {
        const point = { x: (wall.x + wall.width / 2) / arenaWidth, y: .5 };
        if (distance(pointer, point) < 80) {
          const action = me.spectating ? teams[wall.team] : me.team === wall.team ? "Defend" : "Destroy";
          hovered = `${action} Nexus · ${wall.hp} HP`;
        }
      }
      if (wall.kind !== "reflector" && wall.kind !== "gate") continue;
      const x = pointer.x * arenaWidth - wall.x;
      const z = pointer.y * arenaHeight - wall.y;
      const offset = ((wall.kind === "gate" ? 54 : 32) - fireHeight) * rise / tilt / Math.SQRT2;
      if (wall.hp !== 0 && x >= -6 && x <= wall.width + offset + 6 && z >= -offset-6 && z <= wall.height+6) {
        hovered = wall.kind === "reflector" ? "Reflector · Missiles bounce along the purple line" :
          `Blast gate · ${wall.hp} hit${wall.hp === 1 ? "" : "s"} to open both gates in this lane`;
      }
    }
  }
  write(nearby, hovered || message);
}

function countdown(ms: number) {
  return (Math.ceil(ms / 100) / 10).toFixed(1) + "s";
}

const hotbar = get("hotbar");

function paintSlot(id: string, remaining: number, duration: number, active = false) {
  const slot = get(id);
  const cooling = remaining > 0 && !active;
  slot.classList.toggle("cooling", cooling);
  slot.style.setProperty("--charge", String(cooling ? Math.max(0, 1 - remaining / duration) : 1));
  write(slot.querySelector("span")!, active ? "NOW" : cooling ? countdown(remaining) : "READY");
}

export function paintHotbar(me: Player, now: number, over: boolean) {
  hotbar.hidden = over || !!me.spectating || !!me.dead;
  get("heavyStatus").hidden = hotbar.hidden || !me.heavy;
  if (hotbar.hidden) return;
  get("shieldStatus").toggleAttribute("hidden", !me.shield);
  const ammo = ammoAt(me, now);
  const reload = (me.reloadUntil ?? 0) - now;
  const delay = (me.ready ?? 0) - now;
  paintSlot("missile", reload > 0 ? reload : delay,
    reload > 0 ? reloadTime : cooldown);
  get("missile").classList.toggle("reloading", reload > 0);
  write(get("rounds"), `${ammo}/${magazineSize}`);
  get("ammo").querySelectorAll("i").forEach((pip, i) => pip.classList.toggle("loaded", i < ammo));
  paintSlot("boost", (me.refillAt ?? 0) - now, rechargeTime, boosting(me, now));
}

const projectiles = new Map<number, HTMLElement>();
export function renderMissiles(missiles: Missile[]) {
  const active = new Set(missiles.map(m => m.id));
  for (const [id, node] of projectiles) {
    if (active.has(id)) continue;
    node.remove();
    projectiles.delete(id);
  }
  for (const m of missiles) {
    let node = projectiles.get(m.id);
    if (!node) {
      node = layer(m.heavy ? "missile heavyRocket" : "missile");
      node.dataset.team = String(m.team);
      projectiles.set(m.id, node);
    }
    node.style.transform = `translate(-50%,-50%) rotate(${direction(m.angle).angle}rad)`;
    place(node, m);
  }
}

function heavyImpact(hit: Point) {
  const blast = layer("burst heavyBlast");
  place(blast, hit);
  blast.style.setProperty("--radius", blastRadius / span * 100 + "cqw");
  blast.style.transform = `scaleY(${tilt})`;
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (let i = 0; i < 36; i++) {
      const shard = document.createElement("i");
      shard.style.setProperty("--angle", (i * 10 + Math.random() * 6) + "deg");
      shard.style.setProperty("--range", (2 + Math.random() * 3.5) + "cqw");
      shard.style.animationDuration = (350 + Math.random() * 350) + "ms";
      blast.append(shard);
    }
  }
  window.setTimeout(() => blast.remove(), 750);
}

export function impactEffect(play: Play, victim?: Player, self = false) {
  if (play.detonation) return heavyImpact(play.hit);
  const lethal = play.hp === 0;
  const center = lethal && victim ? victim : play.hit;
  const burst = layer("burst " + (lethal ? "wreck" : play.reflected ? "reflection" : play.blocked ? "deflect" : victim ? "strike" : "ricochet"));
  burst.dataset.team = String(victim?.team ?? play.team);
  place(burst, center);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduced) {
    if (lethal && self) {
      get("field").animate(["0 0", "-15px 8px", "12px -9px", "-10px -5px", "7px 6px",
        "-3px 2px", "2px -1px", "0 0"].map(translate => ({ translate })), { duration: 410 });
    }
    const count = lethal ? 44 : victim ? 24 : 11;
    for (let i = 0; i < count; i++) {
      const spark = document.createElement("i");
      const angle = lethal ? i * 2 * Math.PI / count : play.angle + Math.PI + (Math.random() - .5) * 2.8;
      spark.style.setProperty("--angle", direction(angle).angle + "rad");
      spark.style.setProperty("--range", (lethal ? 3 + Math.random() * 8 : 1 + Math.random() * 3) + "cqw");
      spark.style.animationDuration = (lethal ? 450 + Math.random() * 400 : 160 + Math.random() * 160) + "ms";
      burst.append(spark);
    }
  }
  window.setTimeout(() => burst.remove(), lethal ? 1150 : 400);
}

export function avatar(player: Player, local = false) {
  const tag = layer("tag");
  tag.classList.toggle("bot", !!player.bot);
  const plate = document.createElement("div");
  plate.className = "nameplate";
  const name = document.createElement("span");
  name.className = "playerName";
  const health = healthBar(maxHp);
  plate.append(name, health.node);
  tag.append(plate);
  const guide = local ? document.createElement("div") : undefined;
  const bounce = local ? document.createElement("div") : undefined;
  if (guide && bounce) {
    bounce.className = "aimGuide bank";
    tag.prepend(bounce);
    guide.className = "aimGuide";
    tag.prepend(guide);
  }
  const cursor = createTank(local, tag, world);
  tag.dataset.team = String(player.team);
  const label = { tag, plate, center: cursor.center, local };
  plates.add(label);
  if (local) tag.classList.add("self");
  let lastTeam: Team | undefined;
  let shownAngle = player.heading ?? 0;
  let lastAim = 0;
  return {
    player,
    aim(pointer: Point | undefined, map: Battlefield, now: number) {
      const origin = cursor.center;
      let angle = this.player.heading ?? 0;
      if (pointer) {
        const distance = Math.hypot((pointer.x - origin.x) * arenaWidth, (pointer.y - origin.y) * arenaHeight);
        angle = distance < 16 ? shownAngle : heading(origin, pointer);
      }
      const delta = angle - shownAngle;
      const weight = 1 - Math.exp(-Math.max(0, now - lastAim) / 32);
      shownAngle += Math.atan2(Math.sin(delta), Math.cos(delta)) * weight;
      lastAim = now;
      cursor.aim(shownAngle);
      if (!guide || !bounce) return;
      const path = aimPath(origin, shownAngle, map);
      const screen = direction(shownAngle);
      guide.style.transform = `rotate(${screen.angle}rad)`;
      const length = path.length * screen.scale / span * 100;
      guide.style.width = length + "cqw";
      bounce.hidden = !path.bounce;
      if (path.bounce) {
        const bank = direction(path.bounce.angle);
        bounce.style.transform = `rotate(${screen.angle}rad) translateX(${length}cqw) rotate(${bank.angle-screen.angle}rad)`;
        bounce.style.width = path.bounce.length * bank.scale / span * 100 + "cqw";
      }
    },
    move: cursor.move,
    paint(live: boolean) {
      const p = this.player;
      if (guide) guide.hidden = !live;
      if (bounce && !live) bounce.hidden = true;
      if (p.spectating) return;
      if (p.team !== lastTeam) {
        lastTeam = p.team;
        tag.dataset.team = String(p.team);
        cursor.team(p.team);
      }
      tag.classList.toggle("shielded", !!p.shield);
      health.update(p.hp);
      write(name, p.name);
    },
    remove() {
      plates.delete(label);
      tag.remove();
      cursor.remove();
    }
  };
}

export function scoreboard(match: Match, me: Player, now: number) {
  const { startedAt, restartAt } = match;
  const over = match.phase === "over";
  const secs = Math.max(0, restartAt === undefined
    ? Math.floor((now - startedAt) / 1000)
    : Math.ceil((restartAt - now) / 1000));
  const victor = nexusWinner(match.map);
  const winner = victor === undefined ? "Draw" : teams[victor] + " wins";
  write(get("clock"), Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0"));
  const warning = gateLanes.find(lane => {
    const remaining = startedAt + lane.opensAt - now;
    return !over && remaining > 0 && remaining <= 5000 && match.map.walls.some(w =>
      w.kind === "gate" && w.hp && w.y + w.height/2 === lane.y);
  });
  write(get("mapName"), warning ? `${warning.name} gates open in ${Math.ceil((startedAt + warning.opensAt - now)/1000)}s` : maps[match.map.index].name);
  get("mapName").classList.toggle("warning", !!warning);
  write(get("mode"), over ? "Rematch" : "Nexus HP");
  write(get("volt"), String(nexus(match.map, 0)?.hp ?? 0));
  write(get("ember"), String(nexus(match.map, 1)?.hp ?? 0));
  write(get("identity"), (me.spectating ? "Watching" : teams[me.team]) + " / " + me.name);
  const team = me.spectating ? "watch" : String(me.team);
  if (get("identity").dataset.team !== team) get("identity").dataset.team = team;
  write(get("winner"), winner);
  write(get("rematch"), "Next round in " + secs + "s");
  write(get("hint"), over ? "Round complete" : me.spectating ? "Spectating" :
    me.dead ? `Respawning in ${Math.max(0, Math.ceil(((me.respawnAt ?? now) - now) / 1000))}s` : `${me.hp} / 3 HP`);
  write(get("rules"), me.spectating ? "Choose a team to join" :
    me.dead ? "Defend your Nexus" : "WASD / ↑↓←→ move · Click / Space / X fire · R reload · Shift boost");
}


export function leaderboard(match: Match, roster: Player[], me: Player) {
  get("banner").hidden = !match.results;
  if (match.results) {
    const results = match.results.map(p => {
      const row = document.createElement("tr");
      row.dataset.team = String(p.team);
      if (p.id === me.id) row.setAttribute("aria-current", "true");
      const label = p.name + (p.bot ? " · BOT" : "");
      const accuracy = p.shots ? Math.round(100 * p.hits / p.shots) + "%" : "—";
      for (const value of [label, p.frags, p.damage, p.shots, p.hits, accuracy]) {
        row.insertCell().textContent = String(value);
      }
      return row;
    });
    get("results").replaceChildren(...results);
  }
  const score = (p: Player) => match.frags[p.id] ?? 0;
  const ranked = roster.filter(p => !p.spectating)
    .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
  write(get("myScore"), me.spectating ? "Watching" : score(me) + (score(me) === 1 ? " frag" : " frags"));
  const rows = ranked.map((p, i) => {
    const row = document.createElement("li");
    row.dataset.team = String(p.team);
    if (p.id === me.id) row.setAttribute("aria-current", "true");
    const rank = document.createElement("small");
    rank.textContent = String(i + 1);
    const name = document.createElement("span");
    name.textContent = p.name;
    const badge = document.createElement("small");
    badge.textContent = p.bot ? "BOT" : "";
    const frags = document.createElement("b");
    frags.textContent = String(score(p));
    row.append(rank, name, badge, frags);
    return row;
  });
  get("rankings").replaceChildren(...rows);
}
