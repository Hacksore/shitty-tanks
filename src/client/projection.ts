import { arenaWidth, arenaHeight, keys, type Point } from "../protocol.ts";

// Camera looks from (-X, +Y, +Z). Ground coordinates use X and Z.
export const span = 2100;
export const tilt = 1 / Math.sqrt(3);
export const rise = Math.sqrt(1 - tilt * tilt);
export const fireHeight = 15;

export function project(p: Point, height = fireHeight): Point {
  const x = (p.x - .5) * arenaWidth;
  const z = (p.y - .5) * arenaHeight;
  return {
    x: .5 + (x + z) / Math.SQRT2 / span,
    y: .5 + ((z - x) / Math.SQRT2 - height * rise / tilt) / span,
  };
}

export function unproject(p: Point): Point {
  const right = (p.x - .5) * span;
  const down = (p.y - .5) * span + fireHeight * rise / tilt;
  return {
    x: .5 + (right - down) / Math.SQRT2 / arenaWidth,
    y: .5 + (right + down) / Math.SQRT2 / arenaHeight,
  };
}

export function direction(angle: number) {
  const x = Math.cos(angle - Math.PI / 4);
  const y = Math.sin(angle - Math.PI / 4) * tilt;
  return { angle: Math.atan2(y, x), scale: Math.hypot(x, y) };
}

export function worldKeys(held: number) {
  const right = Number(!!(held & keys.KeyD)) - Number(!!(held & keys.KeyA));
  const down = Number(!!(held & keys.KeyS)) - Number(!!(held & keys.KeyW));
  const x = right - down, z = right + down;
  return (x > 0 ? keys.KeyD : x < 0 ? keys.KeyA : 0) |
    (z > 0 ? keys.KeyS : z < 0 ? keys.KeyW : 0);
}

// Normalized crop shared by Three.js, world-space HUD elements and the minimap.
export function cameraView(focus?: Point) {
  if (!focus) return { x: 0, y: 0, size: 1 };
  const size = 1 / 2.45;
  const center = project(focus);
  const offset = (v: number) => Math.max(0, Math.min(1 - size, v - size / 2));
  return { x: offset(center.x), y: offset(center.y), size };
}
