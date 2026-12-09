/**
 * The pure parts of the examiner's orb: a sphere of dots joined to their
 * nearest neighbours, turned and projected onto a flat square, and swelling
 * with the level of the examiner's voice and with nothing else (docs/DESIGN_GUIDE.md, section 5).
 * Nothing here draws or keeps time; the component does both.
 */

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** A dot as drawn: position in the unit square around the centre, and how near it is (0 at the back, 1 at the front). */
export interface Projected {
  x: number;
  y: number;
  near: number;
}

export const ORB_POINTS = 120;
export const ORB_NEIGHBOURS = 3;
/** How much the orb grows at the loudest. */
export const ORB_SWELL = 0.16;
/** The orb is drawn a little turned and tipped, so it reads as a sphere and not as a flat net. It does not turn. */
export const ORB_ANGLE = 0.6;
export const ORB_TILT = 0.35;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/** A fixed number in [0, 1) for each index: the same scatter every time, with no random source. */
function scatter(i: number): number {
  const v = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * `n` points spread over the unit sphere: a Fibonacci lattice, each point
 * nudged a little so the net looks drawn rather than gridded. The same `n`
 * always gives the same points.
 */
export function spherePoints(n: number): Point3[] {
  const points: Point3[] = [];
  for (let i = 0; i < n; i++) {
    const y = Math.max(-1, Math.min(1, 1 - (2 * (i + 0.5)) / n + (scatter(i) - 0.5) * (1.4 / n)));
    const ring = Math.sqrt(1 - y * y);
    const angle = i * GOLDEN_ANGLE + (scatter(i + n) - 0.5) * 0.5;
    points.push({ x: Math.cos(angle) * ring, y, z: Math.sin(angle) * ring });
  }
  return points;
}

const distance = (a: Point3, b: Point3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Each point joined to its `k` nearest points. A pair is listed once, lower index first. */
export function sphereEdges(points: Point3[], k: number): [number, number][] {
  const seen = new Set<string>();
  const edges: [number, number][] = [];
  points.forEach((point, i) => {
    const nearest = points
      .map((other, j) => ({ j, d: j === i ? Infinity : distance(point, other) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, k);
    for (const { j } of nearest) {
      const pair: [number, number] = i < j ? [i, j] : [j, i];
      const key = `${pair[0]}-${pair[1]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push(pair);
    }
  });
  return edges;
}

/**
 * One point as drawn: turned by `angle` about the upright axis, tipped by
 * `tilt`, pushed out by `radius`, and seen straight on.
 */
export function project(point: Point3, angle: number, tilt: number, radius: number): Projected {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const x = point.x * cos + point.z * sin;
  const z1 = -point.x * sin + point.z * cos;
  const y = point.y * Math.cos(tilt) - z1 * Math.sin(tilt);
  const z = point.y * Math.sin(tilt) + z1 * Math.cos(tilt);
  return { x: x * radius, y: y * radius, near: (z + 1) / 2 };
}

/** How large the orb is drawn at this level, as a share of its size in silence. It follows the voice and nothing else. */
export function orbScale(level: number): number {
  return 1 + Math.max(0, Math.min(1, level)) * ORB_SWELL;
}

/**
 * The level after `dtMs` of moving toward `target`: it rises quickly and falls
 * slowly, as a voice meter does, so the orb does not flicker between syllables.
 */
export function easeLevel(current: number, target: number, dtMs: number): number {
  const time = target > current ? 60 : 180;
  const step = 1 - Math.exp(-Math.max(0, dtMs) / time);
  return current + (target - current) * step;
}
