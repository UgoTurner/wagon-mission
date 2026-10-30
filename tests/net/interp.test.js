import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBuffer, lerpAngle } from '../../src/net/interp.js';

test('samples between the two snapshots around now - delay', () => {
  const b = createBuffer({ delay: 0.1 });
  b.push(0, { v: 0 });
  b.push(0.1, { v: 1 });
  const s = b.sample(0.15);
  assert.equal(s.a.t, 0);
  assert.equal(s.b.t, 0.1);
  assert.ok(Math.abs(s.k - 0.5) < 1e-9);
  assert.equal(s.a.state.v, 0);
});

test('holds the last snapshot past the end (no extrapolation)', () => {
  const b = createBuffer({ delay: 0.1 });
  b.push(0, {});
  b.push(0.1, {});
  const s = b.sample(1);
  assert.equal(s.a, s.b);
  assert.equal(s.k, 0);
  assert.equal(s.a.t, 0.1);
});

test('holds the first snapshot before the start', () => {
  const b = createBuffer({ delay: 0.1 });
  b.push(5, {});
  b.push(5.1, {});
  const s = b.sample(5);
  assert.equal(s.a.t, 5);
  assert.equal(s.k, 0);
});

test('empty buffer samples to null', () => {
  assert.equal(createBuffer().sample(1), null);
});

test('stale buffer', () => {
  const b = createBuffer({ staleAfter: 2 });
  assert.equal(b.stale(0), true);
  b.push(0, {});
  assert.equal(b.stale(2.5), true);
  assert.equal(b.stale(1), false);
});

test('out-of-order pushes stay sorted', () => {
  const b = createBuffer({ delay: 0 });
  b.push(0.2, { v: 2 });
  b.push(0.1, { v: 1 });
  const s = b.sample(0.15);
  assert.equal(s.a.state.v, 1);
  assert.equal(s.b.state.v, 2);
});

test('keeps at most 32 entries', () => {
  const b = createBuffer({ delay: 0 });
  for (let i = 0; i < 100; i++) b.push(i, { i });
  assert.equal(b.size, 32);
  assert.equal(b.sample(0).a.state.i, 68);
});

test('lerpAngle goes the short way round', () => {
  assert.ok(Math.abs(Math.abs(lerpAngle(3.1, -3.1, 0.5)) - Math.PI) < 0.01);
  assert.ok(Math.abs(lerpAngle(0, 1, 0.25) - 0.25) < 1e-9);
});
