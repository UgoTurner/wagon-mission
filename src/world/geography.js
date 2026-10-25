import * as THREE from 'three';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';

export function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rand = mulberry32(1337);
const noise = new SimplexNoise({ random: mulberry32(42) });

export const WORLD_SIZE = 600;
export const TERRAIN_SEG = 320;
export const PLAY_RADIUS = 170;
export const WATER_LEVEL = 0;
export const RIVER_HALF_WIDTH = 4;

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// The river comes up the valley from the south past the farm (x = riverX(z) there), then swings
// round in a wide bend and flows off east right across the way north, towards the mountains.
export function riverX(z) {
  return 22 * Math.sin(z * 0.018) + 7 * Math.sin(z * 0.047 + 1.3) - 10;
}

const riverCurve = (() => {
  const pts = [];
  for (let z = 300; z >= -16; z -= 8) pts.push(new THREE.Vector3(riverX(z), 0, z));
  for (const [x, z] of [[-14, -40], [-12, -72], [-2, -104], [22, -124], [55, -132], [90, -126], [125, -132], [165, -140], [210, -144], [260, -140], [320, -134]]) pts.push(new THREE.Vector3(x, 0, z));
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
})();
const RIVER_LENGTH = riverCurve.getLength();
// Samples every metre along the river: position, unit tangent (downstream order is irrelevant) and distance along.
export const riverPath = riverCurve.getSpacedPoints(Math.round(RIVER_LENGTH)).map((p, i, all) => {
  const a = all[Math.max(0, i - 1)], b = all[Math.min(all.length - 1, i + 1)];
  const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return { x: p.x, z: p.z, tx: (b.x - a.x) / len, tz: (b.z - a.z) / len, s: (i * RIVER_LENGTH) / (all.length - 1) };
});
export const riverAt = (s) => riverPath[Math.max(0, Math.min(riverPath.length - 1, Math.round((s / RIVER_LENGTH) * (riverPath.length - 1))))];

// Distance to the river and how far along it the nearest point is, precomputed on a 2 m grid (exact
// polyline distances would be far too slow for the per-frame terrain lookups). Capped at 90 m: nothing
// shaped by the river reaches further, and the cap lets far cells skip most of the search.
const RIVER_REACH = 90;
const GRID = 2, GN = Math.round(WORLD_SIZE / GRID) + 1;
const gridD = new Float32Array(GN * GN), gridS = new Float32Array(GN * GN);
{
  const CHUNK = 16;
  const chunks = [];
  for (let i = 0; i < riverPath.length - 1; i += CHUNK) {
    const seg = riverPath.slice(i, Math.min(riverPath.length, i + CHUNK + 1));
    const cx = seg.reduce((a, p) => a + p.x, 0) / seg.length, cz = seg.reduce((a, p) => a + p.z, 0) / seg.length;
    chunks.push({ seg, cx, cz, r: Math.max(...seg.map((p) => Math.hypot(p.x - cx, p.z - cz))) });
  }
  for (let k = 0; k < GN; k++) for (let i = 0; i < GN; i++) {
    const x = -WORLD_SIZE / 2 + i * GRID, z = -WORLD_SIZE / 2 + k * GRID;
    let best = RIVER_REACH, bestS = 0;
    for (const c of chunks) {
      if (Math.hypot(x - c.cx, z - c.cz) - c.r > best) continue;
      for (let j = 0; j < c.seg.length - 1; j++) {
        const a = c.seg[j], b = c.seg[j + 1];
        const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez;
        const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2));
        const d = Math.hypot(x - a.x - ex * t, z - a.z - ez * t);
        if (d < best) { best = d; bestS = a.s + (b.s - a.s) * t; }
      }
    }
    gridD[k * GN + i] = best;
    gridS[k * GN + i] = bestS;
  }
}
function gridSample(arr, x, z) {
  const gx = Math.max(0, Math.min(GN - 1.001, (x + WORLD_SIZE / 2) / GRID));
  const gz = Math.max(0, Math.min(GN - 1.001, (z + WORLD_SIZE / 2) / GRID));
  const i = Math.floor(gx), k = Math.floor(gz), fx = gx - i, fz = gz - k;
  const o = k * GN + i;
  return (arr[o] * (1 - fx) + arr[o + 1] * fx) * (1 - fz) + (arr[o + GN] * (1 - fx) + arr[o + GN + 1] * fx) * fz;
}
// Where the route north crosses the river: it spreads into a broad, slow reach there for the bridge.
const CROSSING_AIM = { x: 40, z: -130 };
export const CROSSING = riverPath.reduce((a, p) => (Math.hypot(p.x - CROSSING_AIM.x, p.z - CROSSING_AIM.z) < Math.hypot(a.x - CROSSING_AIM.x, a.z - CROSSING_AIM.z) ? p : a));
export function riverWiden(s) {
  return 4.5 * Math.exp(-(((s - CROSSING.s) / 26) ** 2));
}
export const riverAlong = (x, z) => gridSample(gridS, x, z);

// Distance from the river's edge zone: the same everywhere, however wide the river is there.
export function riverDistance(x, z) {
  return gridSample(gridD, x, z) - riverWiden(gridSample(gridS, x, z));
}

function fbm(x, z, oct = 4) {
  let a = 1, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise.noise(x * f, z * f);
    n += a; a *= 0.5; f *= 2.03;
  }
  return s / n;
}

export function heightAt(x, z) {
  const d = riverDistance(x, z);
  let h = 2.5 + 9 * (fbm(x * 0.007, z * 0.007) * 0.5 + 0.5) + 1.2 * noise.noise(x * 0.04, z * 0.04);
  h *= smoothstep(4, 60, d);
  h += 0.9;

  // Ring of taller hills hides the world edge; a gorge stays open where the river leaves.
  const r = Math.max(Math.abs(x), Math.abs(z));
  // Skipped inside the ring (factor 0): saves an fbm on every in-play lookup.
  if (r > 160) h += smoothstep(160, 280, r) * smoothstep(6, 30, d) * (30 + 25 * fbm(x * 0.01 + 7, z * 0.01));

  const bank = smoothstep(RIVER_HALF_WIDTH * 0.5, RIVER_HALF_WIDTH + 3.5, d);
  return -1.5 + (h + 1.5) * bank;
}

export function noise2(x, z) {
  return noise.noise(x, z);
}

export { smoothstep };

// Clover patches in [0, 1]; shared by the terrain tint and the 3D clover so both line up.
export function cloverAmount(x, z) {
  const n = noise.noise(x * 0.045 + 90.0, z * 0.045 - 40.0) * 0.75 + noise.noise(x * 0.14, z * 0.14 + 7.0) * 0.25;
  return smoothstep(0.28, 0.48, n) * smoothstep(RIVER_HALF_WIDTH + 2, RIVER_HALF_WIDTH + 5, riverDistance(x, z));
}

// Height of the rendered terrain mesh (its triangles), which can differ from heightAt by a few
// centimetres between vertices; feet must sit on what is drawn.
export function groundHeight(x, z) {
  const cell = WORLD_SIZE / TERRAIN_SEG;
  const gx = (x + WORLD_SIZE / 2) / cell, gz = (z + WORLD_SIZE / 2) / cell;
  const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const h = (i, k) => heightAt(-WORLD_SIZE / 2 + i * cell, -WORLD_SIZE / 2 + k * cell);
  // Same diagonal split as PlaneGeometry.
  if (fx + fz <= 1) {
    const a = h(ix, iz);
    return a + (h(ix + 1, iz) - a) * fx + (h(ix, iz + 1) - a) * fz;
  }
  const c = h(ix + 1, iz + 1);
  return c + (h(ix, iz + 1) - c) * (1 - fx) + (h(ix + 1, iz) - c) * (1 - fz);
}

// Walkable things built over the terrain (the bridge deck): deck(x, z) gives their height or null.
let deck = () => null;
export function setDeck(fn) { deck = fn; }
// Height to stand on: the deck where there is one, if coming from above it (not climbing out of the
// water onto it), else the terrain.
export function surfaceHeight(x, z, fromY = Infinity) {
  const g = groundHeight(x, z);
  const d = deck(x, z);
  return d !== null && d > g && fromY > d - 0.45 ? d : g;
}
