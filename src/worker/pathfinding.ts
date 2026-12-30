import { arenaHeight, arenaWidth, geometry, obstruction, tankRadius, type Battlefield, type Point } from "../protocol.ts";

function distance(a: Point, b: Point) {
  return Math.hypot((a.x - b.x) * arenaWidth, (a.y - b.y) * arenaHeight);
}

type Corner = Point & { edges: Map<Corner, number> };
type Route = { target: Point; goal: Point; turns: Corner[] };

// A visibility graph preserves narrow lanes without rasterizing the arena. The
// collision bounds already include the tank radius. Allow one extra pixel at turns.
function buildGraph(map: Battlefield) {
  const walls = geometry(map).tankWalls.filter(w => w.block.hp !== 0);
  const clear = (a: Point, b: Point) => !obstruction(a, b.x - a.x, b.y - a.y, walls);
  const corners: Corner[] = [];
  for (const wall of walls) {
    for (const x of [wall.left - 1 / arenaWidth, wall.right + 1 / arenaWidth]) {
      for (const y of [wall.top - 1 / arenaHeight, wall.bottom + 1 / arenaHeight]) {
        if (x < tankRadius / arenaWidth || x > 1 - tankRadius / arenaWidth ||
            y < tankRadius / arenaHeight || y > 1 - tankRadius / arenaHeight) continue;
        if (walls.some(w => x > w.left && x < w.right && y > w.top && y < w.bottom)) continue;
        const corner: Corner = { x, y, edges: new Map() };
        for (const other of corners) {
          if (!clear(corner, other)) continue;
          const cost = distance(corner, other);
          corner.edges.set(other, cost);
          other.edges.set(corner, cost);
        }
        corners.push(corner);
      }
    }
  }
  return { walls, clear, corners, routes: new WeakMap<Point, Route>() };
}

type Graph = ReturnType<typeof buildGraph>;
const graphs = new WeakMap<Battlefield, Graph>();

// A* with straight-line distance as the lower bound. With a small arena graph,
// scan the frontier directly. A visible goal completes the cheapest route.
function search(graph: Graph, start: Point, goal: Point) {
  const open = new Map<Corner, number>();
  const cost = new Map<Corner, number>();
  const parent = new Map<Corner, Corner>();
  function visit(node: Corner, g: number, from?: Corner) {
    if (g >= (cost.get(node) ?? Infinity)) return;
    cost.set(node, g);
    open.set(node, g + distance(node, goal));
    if (from) parent.set(node, from);
  }
  for (const node of graph.corners) {
    if (graph.clear(start, node)) visit(node, distance(start, node));
  }
  while (open.size) {
    let best = Infinity;
    let current!: Corner;
    for (const [node, f] of open) {
      if (f < best) { best = f; current = node; }
    }
    if (graph.clear(current, goal)) {
      const turns: Corner[] = [];
      for (let node: Corner | undefined = current; node; node = parent.get(node)) turns.push(node);
      return turns.reverse();
    }
    open.delete(current);
    const g = cost.get(current)!;
    for (const [next, length] of current.edges) visit(next, g + length, current);
  }
  return [];
}

// Return the target itself for open ground and undefined for an unreachable target.
export function nextWaypoint(map: Battlefield, bot: Point, target: Point): Point | undefined {
  let graph = graphs.get(map);
  if (!obstruction(bot, target.x - bot.x, target.y - bot.y, geometry(map).tankWalls)) {
    graph?.routes.delete(bot);
    return target;
  }
  // Within a round walls can only disappear. Partial damage leaves paths intact.
  if (!graph || graph.walls.some(w => w.block.hp === 0)) {
    graph = buildGraph(map);
    graphs.set(map, graph);
  }
  let route = graph.routes.get(bot);
  if (!route || route.target !== target || distance(route.goal, target) > 32 ||
      (route.turns.length && (!graph.clear(bot, route.turns[0]) || !graph.clear(route.turns.at(-1)!, target)))) {
    route = { target, goal: { x: target.x, y: target.y }, turns: search(graph, bot, target) };
    graph.routes.set(bot, route);
  }
  const turns = route.turns;
  while (turns.length > 1 && graph.clear(bot, turns[1])) turns.shift();
  return turns[0];
}
