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

// Level 4's way north: from the far bank a long stony valley cuts through the ring of hills, then
// climbs to a col between two great peaks. The hills close in again just beyond the col, hiding the
// world edge from up there.
export const passX = (z) => 34 + 6 * Math.sin((z + 155) * 0.045);
export const PASS = { rocksFrom: -164, rocksTo: -236, col: -245, end: -272 };
export const PASS_HALF = 7;
// Valley floor height along z: a gentle rise over the stones, then a long climb pushable by two
// (about 14%), a dip just past the col.
const PASS_FLOOR = [[-150, 3], [-162, 3.6], [-205, 7], [PASS.col, 12.5], [-262, 11.8], [-300, 14]];
function passFloor(z) {
  for (let i = 1; i < PASS_FLOOR.length; i++) {
    const [z1, h1] = PASS_FLOOR[i - 1], [z2, h2] = PASS_FLOOR[i];
    if (z >= z2) return h1 + ((z - z1) / (z2 - z1)) * (h2 - h1);
  }
  return PASS_FLOOR[PASS_FLOOR.length - 1][1];
}
// 1 on the valley floor, fading out up its sides, back towards the river and past the col.
export function passAmount(x, z) {
  if (z > -150 || z < PASS.end) return 0;
  return (1 - smoothstep(PASS_HALF, PASS_HALF + 16, Math.abs(x - passX(z)))) * smoothstep(-150, -162, z) * smoothstep(PASS.end, -262, z);
}
// Beyond the col, out of play: a track cut into the hills, into the dark forest of the next level. It
// bends east so the view from the col ends on trees, not on the world's edge.
export const trailX = (z) => passX(Math.max(z, -262)) + 0.012 * Math.max(0, -268 - z) ** 2;
const trailFloor = (z) => 11.8 + 0.12 * Math.max(0, -262 - z);
function trailAmount(x, z) {
  if (z > -255) return 0;
  return (1 - smoothstep(4, 13, Math.abs(x - trailX(z)))) * smoothstep(-255, -264, z);
}
// The dark forest's ground in [0, 1], for the terrain tint.
export function darkWoods(x, z) {
  return smoothstep(-256, -272, z + noise2(x * 0.08, z * 0.08) * 5) * (1 - smoothstep(35, 60, Math.abs(x - trailX(z))));
}

// The valley sides and the track's banks in [0, 1]: rock, up from a few metres off the floor.
export function cragAmount(x, z) {
  if (z > -158) return 0;
  const d = Math.abs(x - (z > -255 ? passX(z) : trailX(z)));
  return smoothstep(-158, -172, z) * smoothstep(PASS_HALF + 2, PASS_HALF + 10, d) * (1 - smoothstep(PASS_HALF + 45, PASS_HALF + 75, d));
}

// The stony stretch, along z.
const rockyStretch = (z) => smoothstep(PASS.rocksFrom + 6, PASS.rocksFrom, z) * smoothstep(PASS.rocksTo - 8, PASS.rocksTo + 4, z);
// How rough the ground is under a wheel, in [0, 1]: the stones slow the wagon down.
export function roughness(x, z) {
  return z > -150 ? 0 : passAmount(x, z) * rockyStretch(z);
}
// Dry ground in [0, 1]: the whole valley north, its walls included, is earth and rock, not meadow.
export function aridGround(x, z) {
  if (z > -150) return 0;
  // A ragged edge: grass tongues reach down here and there instead of a line along the wall.
  const d = Math.abs(x - passX(z)) + noise2(x * 0.06 + 17, z * 0.06) * 14;
  return smoothstep(-150, -166, z) * (1 - smoothstep(PASS_HALF + 28, PASS_HALF + 75, d));
}
const PEAKS = [{ x: -42, z: -262, h: 135, r: 88 }, { x: 112, z: -252, h: 115, r: 82 }];
// Closeness to a peak in [0, 1] (1 at the summit), for the rock and snow colours.
export function peakAmount(x, z) {
  if (z > -150) return 0;
  return Math.max(...PEAKS.map((p) => Math.max(0, 1 - Math.hypot(x - p.x, z - p.z) / p.r)));
}
// Bare stone in [0, 1]: the valley floor and the mountain flanks.
export function rockyGround(x, z) {
  if (z > -150) return 0;
  return Math.max(passAmount(x, z) * (0.55 + 0.45 * rockyStretch(z)), smoothstep(0.25, 0.6, peakAmount(x, z)));
}

// Darkness in [0, 1]: rises along the valley from the start of the stones to the col, 0 outside the pass.
export function gloomAt(x, z) {
  return passAmount(x, z) * smoothstep(PASS.rocksFrom, PASS.col + 5, z);
}
// How dark the view gets, in [0, 1]: the same rise towards the dark woods, but over the whole width of
// the play area, so climbing a valley wall does not bring the daylight back.
export function shadeAt(x, z) {
  if (z > -150) return 0;
  return (1 - smoothstep(PASS_HALF + 14, PASS_HALF + 30, Math.abs(x - passX(z)))) * smoothstep(-155, PASS.col, z);
}

// Inside the play area: the round valley, plus the way north to the col.
export function inPlay(x, z) {
  if (Math.hypot(x, z) <= PLAY_RADIUS) return true;
  return z < -140 && z > PASS.end && Math.abs(x - passX(z)) < PASS_HALF + 10;
}

// Holds a walker inside the play area: sliding along the edge, else back to its last spot inside
// (`last`, kept up to date here).
export function keepInPlay(p, last) {
  if (inPlay(p.x, p.z)) { last.x = p.x; last.z = p.z; return; }
  if (inPlay(p.x, last.z)) p.z = last.z;
  else if (inPlay(last.x, p.z)) p.x = last.x;
  else { p.x = last.x; p.z = last.z; }
}

// Ground reshaped for the game over the natural terrain, set once before the world is built:
// - pads { x, z, r, fade }: flat discs where a level ends, so the wagon parked there for the next
//   level does not roll off on its own (it only holds still on slopes under 3%).
// - ramps { from, to, profile: [[t, h]], half, fade }: the height along the line from -> to (t in
//   metres from `from`) imposed across a band `half` wide, fading out over `fade` at the sides.
// A ramp keeps well clear of the river; a pad only of the bank the river cuts (see onBank).
let pads = [], ramps = [];
export function shapeGround(shapes) {
  pads = (shapes.pads ?? []).map((p) => ({ ...p, h: landHeight(p.x, p.z, riverDistance(p.x, p.z)) }));
  ramps = (shapes.ramps ?? []).map((r) => {
    const len = Math.hypot(r.to.x - r.from.x, r.to.z - r.from.z);
    return { ...r, ux: (r.to.x - r.from.x) / len, uz: (r.to.z - r.from.z) / len };
  });
  vertexHeights.fill(NaN);
}
const lerpProfile = (profile, t) => {
  for (let i = 1; i < profile.length; i++) {
    const [t1, h1] = profile[i - 1], [t2, h2] = profile[i];
    if (t <= t2) return h1 + ((t - t1) / (t2 - t1)) * (h2 - h1);
  }
  return profile[profile.length - 1][1];
};
function withRamps(x, z, h, d) {
  const nearRiver = smoothstep(10, 20, d);
  for (const r of ramps) {
    const dx = x - r.from.x, dz = z - r.from.z;
    const t = dx * r.ux + dz * r.uz, l = Math.abs(dx * r.uz - dz * r.ux);
    const [t0, t1] = [r.profile[0][0], r.profile[r.profile.length - 1][0]];
    const w = (1 - smoothstep(r.half, r.half + r.fade, l)) * smoothstep(t0 - 4, t0, t) * (1 - smoothstep(t1, t1 + 4, t)) * nearRiver;
    if (w > 0) h += (lerpProfile(r.profile, t) - h) * w;
  }
  return h;
}
function shaped(x, z, h, d) {
  if (!pads.length && !ramps.length) return h;
  const offBank = smoothstep(RIVER_HALF_WIDTH + 3.5, RIVER_HALF_WIDTH + 5, d);
  h = withRamps(x, z, h, d);
  for (const p of pads) {
    const dist = Math.hypot(x - p.x, z - p.z);
    if (dist >= p.r + p.fade) continue;
    const w = offBank;
    if (w <= 0) continue;
    if (dist <= p.r) { h += (p.h - h) * w; continue; }
    // Outside the flat disc only the deviation found at its edge, in this direction, fades out: blending
    // the absolute difference would add slope·(r+fade)/fade on a slope.
    const ex = p.x + ((x - p.x) / dist) * p.r, ez = p.z + ((z - p.z) / dist) * p.r;
    const ed = riverDistance(ex, ez);
    const dev = p.h - withRamps(ex, ez, landHeight(ex, ez, ed), ed);
    h += dev * (1 - (dist - p.r) / p.fade) * w;
  }
  return h;
}

export function heightAt(x, z) {
  const d = riverDistance(x, z);
  return onBank(shaped(x, z, landHeight(x, z, d), d), d);
}
// The river cuts its bed into the land.
function onBank(h, d) {
  const bank = smoothstep(RIVER_HALF_WIDTH * 0.5, RIVER_HALF_WIDTH + 3.5, d);
  return -1.5 + (h + 1.5) * bank;
}

function landHeight(x, z, d) {
  let h = 2.5 + 9 * (fbm(x * 0.007, z * 0.007) * 0.5 + 0.5) + 1.2 * noise.noise(x * 0.04, z * 0.04);
  h *= smoothstep(4, 60, d);
  h += 0.9;

  // Ring of taller hills hides the world edge; a gorge stays open where the river leaves.
  const r = Math.max(Math.abs(x), Math.abs(z));
  // Skipped inside the ring (factor 0): saves an fbm on every in-play lookup.
  if (r > 160) h += smoothstep(160, 280, r) * smoothstep(6, 30, d) * (30 + 25 * fbm(x * 0.01 + 7, z * 0.01));

  if (z < -160) {
    const k = smoothstep(-160, -190, z) * smoothstep(6, 30, d);
    for (const p of PEAKS) {
      const t = Math.max(0, 1 - Math.hypot(x - p.x, z - p.z) / p.r);
      if (t > 0) h += k * p.h * (t ** 1.7 + 0.12 * t * fbm(x * 0.03 + p.x, z * 0.03, 3));
    }
  }
  const a = passAmount(x, z);
  if (a > 0) h += (passFloor(z) + 0.1 * rockyStretch(z) * noise.noise(x * 0.35 + 11, z * 0.35) - h) * a;
  const t = trailAmount(x, z);
  if (t > 0) h = Math.min(h, h + (trailFloor(z) - h) * t);
  const w = cragAmount(x, z);
  if (w > 0) {
    // Rock walls, not earth banks: ridges and gullies down the slope, and ledges in steps of 4 m.
    h += w * 2.6 * (1 - Math.abs(noise.noise(x * 0.11 + 5, z * 0.045)) * 2);
    const f = h / 4, ledge = (Math.floor(f) + smoothstep(0.3, 0.7, f - Math.floor(f))) * 4;
    h += (ledge - h) * w * 0.6;
  }
  return h;
}

export function noise2(x, z) {
  return noise.noise(x, z);
}

export { smoothstep };

// Clover patches in [0, 1]; shared by the terrain tint and the 3D clover so both line up.
export function cloverAmount(x, z) {
  const n = noise.noise(x * 0.045 + 90.0, z * 0.045 - 40.0) * 0.75 + noise.noise(x * 0.14, z * 0.14 + 7.0) * 0.25;
  return smoothstep(0.28, 0.48, n) * smoothstep(RIVER_HALF_WIDTH + 2, RIVER_HALF_WIDTH + 5, riverDistance(x, z)) * (1 - rockyGround(x, z));
}

// Height of the rendered terrain mesh (its triangles), which can differ from heightAt by a few
// centimetres between vertices; feet must sit on what is drawn.
// The mesh's vertex heights are kept as they are worked out: heightAt costs microseconds of noise, and
// the feet, wheels and rope ask for the ground hundreds of times a frame. NaN: not worked out yet;
// shapeGround() empties it.
const VN = TERRAIN_SEG + 1, CELL = WORLD_SIZE / TERRAIN_SEG;
const vertexHeights = new Float32Array(VN * VN).fill(NaN);
// Height of the terrain vertex in column i, row k (x and z growing with them).
export function vertexHeight(i, k) {
  const x = -WORLD_SIZE / 2 + i * CELL, z = -WORLD_SIZE / 2 + k * CELL;
  if (i < 0 || k < 0 || i >= VN || k >= VN) return heightAt(x, z);
  const o = k * VN + i;
  let h = vertexHeights[o];
  if (h !== h) h = vertexHeights[o] = heightAt(x, z);
  return h;
}
export function groundHeight(x, z) {
  const gx = (x + WORLD_SIZE / 2) / CELL, gz = (z + WORLD_SIZE / 2) / CELL;
  const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const h = vertexHeight;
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
