const TRIES = 400;
const SPACING = 3;

function rngFrom(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function distanceToSegment(x, z, { a, b }) {
  const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
  const k = len2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / len2)) : 0;
  return Math.hypot(x - (a.x + dx * k), z - (a.z + dz * k));
}

// Spots beside a route polyline, `near[0]`..`near[1]` metres from it, picked from a seeded stream so every
// player's game gets the same ones. `fallbackNear` is a closer lower bound tried only when the strict
// range runs short (the narrow pass); the order of the spots never depends on isFree's cost.
export function scatter({ route, count, near = [8, 25], seed, isFree, fallbackNear = null }) {
  const lengths = route.map(({ a, b }) => Math.hypot(b.x - a.x, b.z - a.z));
  const total = lengths.reduce((s, l) => s + l, 0);
  const spots = [];
  if (!(total > 0)) return spots;
  const rng = rngFrom(seed);
  const distToRoute = (x, z) => Math.min(...route.map((seg) => distanceToSegment(x, z, seg)));

  const fill = (min, max) => {
    for (let tries = 0; tries < TRIES && spots.length < count; tries++) {
      let d = rng() * total, i = 0;
      while (i < route.length - 1 && d > lengths[i]) { d -= lengths[i]; i++; }
      const { a, b } = route[i];
      const len = lengths[i] || 1;
      const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
      const side = rng() < 0.5 ? -1 : 1, off = min + rng() * (max - min);
      const x = a.x + ux * d - uz * off * side, z = a.z + uz * d + ux * off * side;
      const r = distToRoute(x, z);
      if (r < min || r > max || !isFree(x, z)) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < SPACING)) continue;
      spots.push({ x, z });
    }
  };
  fill(near[0], near[1]);
  if (fallbackNear && spots.length < count) fill(fallbackNear, near[1]);
  return spots;
}

// Caches off the beaten track: centres `far[0]`..`far[1]` metres from the route and CACHE_GAP apart,
// `size` items lying within CACHE_RADIUS of each. Returns the items' spots, cache by cache; fewer than
// asked where the ground runs out (a narrow valley), for the caller to place nearer.
const CACHE_GAP = 20, CACHE_RADIUS = 2.5;
export function caches({ route, count, size = 3, far = [30, 70], seed, isFree }) {
  const centres = scatter({ route, count: Math.ceil(count / size), near: far, seed, isFree })
    .filter((c, i, all) => all.slice(0, i).every((o) => Math.hypot(o.x - c.x, o.z - c.z) >= CACHE_GAP));
  const rng = rngFrom(seed ^ 0x5eed);
  const spots = [];
  for (const c of centres) {
    const items = [];
    for (let tries = 0; tries < 40 && items.length < size && spots.length + items.length < count; tries++) {
      const a = rng() * Math.PI * 2, r = 0.8 + rng() * (CACHE_RADIUS - 0.8);
      const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      if (isFree(x, z) && items.every((s) => Math.hypot(s.x - x, s.z - z) > 1.1)) items.push({ x, z });
    }
    spots.push(...items);
  }
  return spots;
}
