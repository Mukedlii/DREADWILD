/**
 * Isometric foundation for the DREADWILD reboot.
 *
 * Classic 2:1 diamond-tile isometric projection (the technique documented in
 * the long-standing "Creating Isometric Worlds" primer and used by Diablo II
 * and Red Stone Online): the world is simulated in continuous cartesian tile
 * coordinates and only projected to screen space for rendering.
 *
 *   screenX = ORIGIN_X + (cx - cy) * TILE_W / 2
 *   screenY = ORIGIN_Y + (cx + cy) * TILE_H / 2
 *
 * Everything in this file is engine-free (no Phaser imports) so the grid,
 * pathfinding and projection can be reasoned about — and tested — on their own.
 */

export const TILE_W = 64;
export const TILE_H = 32;
export const GRID_W = 48;
export const GRID_H = 48;

/** Screen-space position of cartesian point (0, 0) inside the world. */
export const ORIGIN_X = 1568;
export const ORIGIN_Y = 56;
/** Full pixel size of the projected world (camera bounds). */
export const WORLD_PX_W = 3136;
export const WORLD_PX_H = 1696;

export type Vec = { x: number; y: number };

export function cartToIso(cx: number, cy: number): Vec {
  return {
    x: ORIGIN_X + (cx - cy) * (TILE_W / 2),
    y: ORIGIN_Y + (cx + cy) * (TILE_H / 2),
  };
}

/** Inverse projection: screen/world point -> continuous cartesian tile coords. */
export function isoToCart(sx: number, sy: number): Vec {
  const dx = (sx - ORIGIN_X) / (TILE_W / 2);
  const dy = (sy - ORIGIN_Y) / (TILE_H / 2);
  return { x: (dx + dy) / 2, y: (dy - dx) / 2 };
}

/** Convert a screen-space direction (e.g. joystick or WASD) to a cartesian one. */
export function screenDirToCart(dx: number, dy: number): Vec {
  const cx = (dx / (TILE_W / 2) + dy / (TILE_H / 2)) / 2;
  const cy = (dy / (TILE_H / 2) - dx / (TILE_W / 2)) / 2;
  const len = Math.hypot(cx, cy) || 1;
  return { x: cx / len, y: cy / len };
}

/** Deterministic PRNG so the generated map is identical on every load. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stable 0..1 hash of a tile coordinate, used for ground variation. */
export function tileHash(tx: number, ty: number): number {
  let h = (tx * 374761393 + ty * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const tileIndex = (tx: number, ty: number) => ty * GRID_W + tx;
export const inGrid = (tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < GRID_W && ty < GRID_H;

/** True when a circle of radius r (tile units) at cart position (cx, cy) touches no blocked tile. */
export function circleFree(blocked: Uint8Array, cx: number, cy: number, r: number): boolean {
  const x0 = Math.floor(cx - r), x1 = Math.floor(cx + r);
  const y0 = Math.floor(cy - r), y1 = Math.floor(cy + r);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (!inGrid(tx, ty)) return false;
      if (!blocked[tileIndex(tx, ty)]) continue;
      // Closest point of the tile square to the circle centre.
      const nx = Math.max(tx, Math.min(cx, tx + 1));
      const ny = Math.max(ty, Math.min(cy, ty + 1));
      const dx = cx - nx, dy = cy - ny;
      if (dx * dx + dy * dy < r * r) return false;
    }
  }
  return true;
}

/** Sampled line-of-sight between two cart points for an entity of radius r. */
export function hasLineOfSight(blocked: Uint8Array, x0: number, y0: number, x1: number, y1: number, r: number): boolean {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(1, Math.ceil(dist / 0.15));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!circleFree(blocked, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r)) return false;
  }
  return true;
}

type AStarNode = { i: number; g: number; f: number; from: number };

/**
 * A* over the tile grid (8-directional, diagonals may not cut blocked corners).
 * Returns tile-centre waypoints from the first step up to and including the
 * target tile, or null when unreachable. If the target tile is blocked, the
 * nearest free tile (expanding rings) is used instead.
 */
export function findPath(blocked: Uint8Array, sx: number, sy: number, tx: number, ty: number): Vec[] | null {
  let start = { x: Math.floor(sx), y: Math.floor(sy) };
  let goal = { x: Math.floor(tx), y: Math.floor(ty) };
  if (!inGrid(start.x, start.y) || !inGrid(goal.x, goal.y)) return null;
  if (blocked[tileIndex(goal.x, goal.y)]) {
    const alt = nearestFreeTile(blocked, goal.x, goal.y, 4);
    if (!alt) return null;
    goal = alt;
  }
  if (blocked[tileIndex(start.x, start.y)]) {
    const alt = nearestFreeTile(blocked, start.x, start.y, 3);
    if (!alt) return null;
    start = alt;
  }
  const startI = tileIndex(start.x, start.y);
  const goalI = tileIndex(goal.x, goal.y);
  if (startI === goalI) return [{ x: goal.x + 0.5, y: goal.y + 0.5 }];

  const nodes = new Map<number, AStarNode>();
  const closed = new Set<number>();
  const open: number[] = [startI];
  const heuristic = (i: number) => {
    const x = i % GRID_W, y = Math.floor(i / GRID_W);
    const dx = Math.abs(x - goal.x), dy = Math.abs(y - goal.y);
    return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy);
  };
  nodes.set(startI, { i: startI, g: 0, f: heuristic(startI), from: -1 });

  const DIRS = [
    { dx: 1, dy: 0, c: 1 }, { dx: -1, dy: 0, c: 1 }, { dx: 0, dy: 1, c: 1 }, { dx: 0, dy: -1, c: 1 },
    { dx: 1, dy: 1, c: 1.4142 }, { dx: 1, dy: -1, c: 1.4142 }, { dx: -1, dy: 1, c: 1.4142 }, { dx: -1, dy: -1, c: 1.4142 },
  ];

  while (open.length) {
    // Linear scan for the lowest f — the grid is only 48x48, this stays cheap.
    let bestAt = 0;
    for (let k = 1; k < open.length; k++) {
      if ((nodes.get(open[k])?.f ?? Infinity) < (nodes.get(open[bestAt])?.f ?? Infinity)) bestAt = k;
    }
    const current = open.splice(bestAt, 1)[0];
    if (current === goalI) {
      const path: Vec[] = [];
      let n: AStarNode | undefined = nodes.get(current);
      while (n && n.from !== -1) {
        path.push({ x: (n.i % GRID_W) + 0.5, y: Math.floor(n.i / GRID_W) + 0.5 });
        n = nodes.get(n.from);
      }
      return path.reverse();
    }
    closed.add(current);
    const cx = current % GRID_W, cy = Math.floor(current / GRID_W);
    const cur = nodes.get(current)!;
    for (const d of DIRS) {
      const nx = cx + d.dx, ny = cy + d.dy;
      if (!inGrid(nx, ny)) continue;
      const ni = tileIndex(nx, ny);
      if (blocked[ni] || closed.has(ni)) continue;
      if (d.dx !== 0 && d.dy !== 0) {
        // No corner cutting: both orthogonal neighbours must be free.
        if (blocked[tileIndex(cx + d.dx, cy)] || blocked[tileIndex(cx, cy + d.dy)]) continue;
      }
      const g = cur.g + d.c;
      const prev = nodes.get(ni);
      if (!prev || g < prev.g) {
        nodes.set(ni, { i: ni, g, f: g + heuristic(ni), from: current });
        if (!prev) open.push(ni);
      }
    }
  }
  return null;
}

export function nearestFreeTile(blocked: Uint8Array, tx: number, ty: number, maxRing: number): { x: number; y: number } | null {
  if (inGrid(tx, ty) && !blocked[tileIndex(tx, ty)]) return { x: tx, y: ty };
  for (let ring = 1; ring <= maxRing; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const x = tx + dx, y = ty + dy;
        if (inGrid(x, y) && !blocked[tileIndex(x, y)]) return { x, y };
      }
    }
  }
  return null;
}
