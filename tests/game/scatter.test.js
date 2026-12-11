import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scatter, caches } from '../../src/game/scatter.js';

const route = [{ a: { x: 0, z: 0 }, b: { x: 0, z: -100 } }, { a: { x: 0, z: -100 }, b: { x: 60, z: -100 } }];
const opts = { route, count: 5, near: [8, 25], seed: 7, isFree: () => true };
const toRoute = ({ x, z }) => Math.min(...route.map(({ a, b }) => {
  const dx = b.x - a.x, dz = b.z - a.z, k = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a.x - dx * k, z - a.z - dz * k);
}));

test('a seed gives the same spots, all 8-25 m from the route, as many as asked', () => {
  const spots = scatter(opts);
  assert.equal(spots.length, 5);
  assert.deepEqual(scatter(opts), spots);
  assert.notDeepEqual(scatter({ ...opts, seed: 8 }), spots);
  for (const s of spots) assert.ok(toRoute(s) >= 8 - 1e-9 && toRoute(s) <= 25 + 1e-9, `${toRoute(s)}`);
});

test('isFree is respected', () => {
  const spots = scatter({ ...opts, count: 12, isFree: (x) => x > 0 });
  assert.equal(spots.length, 12);
  assert.ok(spots.every((s) => s.x > 0));
});

test('the closer fallback only kicks in when the strict range is short', () => {
  const narrow = { ...opts, count: 4, isFree: (x, z) => Math.abs(x) < 6 && z < -10 && z > -90 };
  assert.equal(scatter(narrow).length, 0);
  const relaxed = scatter({ ...narrow, fallbackNear: 3 });
  assert.equal(relaxed.length, 4);
  assert.ok(relaxed.every((s) => toRoute(s) >= 3));
});

test('caches lie far from the route, apart, their items close together', () => {
  const spots = caches({ route, count: 7, size: 3, far: [30, 70], seed: 11, isFree: () => true });
  assert.equal(spots.length, 7);
  assert.deepEqual(caches({ route, count: 7, size: 3, far: [30, 70], seed: 11, isFree: () => true }), spots);
  for (const s of spots) assert.ok(toRoute(s) >= 30 - 2.5 && toRoute(s) <= 70 + 2.5, `${toRoute(s)}`);
  const [a, b] = [spots[0], spots[3]];
  assert.ok(Math.hypot(spots[1].x - a.x, spots[1].z - a.z) < 5);
  assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 15);
});

test('caches come up short where the ground runs out', () => {
  assert.equal(caches({ route, count: 4, seed: 3, isFree: (x, z) => Math.abs(x) < 6 && z < -10 && z > -90 }).length, 0);
});
