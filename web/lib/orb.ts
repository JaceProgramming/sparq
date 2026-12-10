/**
 * The pure parts of the examiner's orb: a sphere of dots joined to their
 * nearest neighbours, turned and projected onto a flat square. While the
 * examiner speaks it turns, and its surface swells and ripples with the level
 * of the voice (docs/DESIGN_GUIDE.md, section 5, and docs/DECISIONS.md D-028).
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
/** How much the whole orb grows at the loudest. */
export const ORB_SWELL = 0.07;
/** How far the surface rises and falls at the loudest, as a share of the radius. */
export const ORB_WAVE = 0.11;
/** How far it still rises and falls while the examiner speaks but the voice is between sounds. */
export const ORB_WAVE_FLOOR = 0.015;
/** One full turn, in milliseconds, while the examiner speaks. */
export const ORB_SPIN_MS = 18000;
/** The axis is tipped, so the turn reads as a sphere and not as a flat wheel. */
export const ORB_TILT = 0.35;
/** The largest the surface gets: the orb is fitted to this, so it never leaves its square. */
export const ORB_REACH = 1 + ORB_SWELL + ORB_WAVE + ORB_WAVE_FLOOR;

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

/**
 * A smooth wave over the sphere, from -1 to 1: three slow waves crossing it in
 * different directions. Dots that are near each other get near values, so the
 * surface moves as one skin and not as loose dots. It drifts with time.
 */
export function surfaceWave(p: Point3, ms: number): number {
  const a = Math.sin(3.1 * p.x + 2.3 * p.y + ms * 0.0021);
  const b = Math.sin(2.7 * p.y - 3.3 * p.z + ms * 0.0017 + 1.3);
  const c = Math.sin(3.7 * p.z + 1.9 * p.x - ms * 0.0025 + 2.1);
  return (a + b + c) / 3;
}

/**
 * How far out one dot sits, as a share of the radius at rest. `level` is the
 * voice (0 to 1) and `active` how much the examiner is speaking at all (0 to 1,
 * easing in and out). Silent and inactive, every dot is on the unit sphere.
 */
export function surfaceRadius(p: Point3, ms: number, level: number, active: number): number {
  const voice = Math.max(0, Math.min(1, level));
  const on = Math.max(0, Math.min(1, active));
  return 1 + voice * ORB_SWELL + surfaceWave(p, ms) * (voice * ORB_WAVE + on * ORB_WAVE_FLOOR);
}

/**
 * The level after `dtMs` of moving toward `target`: it rises quickly and falls
 * more slowly, as a voice meter does, so the orb does not flicker between syllables.
 */
export function easeLevel(current: number, target: number, dtMs: number): number {
  return easeToward(current, target, dtMs, target > current ? 50 : 120);
}

/** `current` after `dtMs` of moving toward `target`, covering about two thirds of the way every `timeMs`. */
export function easeToward(current: number, target: number, dtMs: number, timeMs: number): number {
  const step = 1 - Math.exp(-Math.max(0, dtMs) / timeMs);
  return current + (target - current) * step;
}
