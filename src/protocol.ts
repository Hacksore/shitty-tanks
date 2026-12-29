export const capacity = 100;
export const tick = 50;
export const roomPattern = /^[a-z0-9_-]{1,32}$/;
export type Point = { x: number; y: number };
export type Player = Point & { id: string; windows: boolean };
export type Update =
  | { type: "welcome"; id: string; players: Player[] }
  | { type: "move"; players: Player[] }
  | { type: "leave"; id: string }
  | { type: "full" };
