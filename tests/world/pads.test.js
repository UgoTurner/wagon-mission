import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heightAt, groundHeight, shapeGround, passX, PASS } from '../../src/world/geography.js';

test('a flag pad is flat within 3.5 m and its fade stays gentle on the way in', () => {
  const x = passX(PASS.col), z = PASS.col;
  const slopes = () => Array.from({ length: 32 }, (_, i) => Math.abs(heightAt(x, z + 16 - i * 0.5) - heightAt(x, z + 15.5 - i * 0.5)) / 0.5);
  const natural = slopes();
  shapeGround({ pads: [{ x, z, r: 4, fade: 12 }] });
  try {
    const h = heightAt(x, z);
    for (let a = 0; a < Math.PI * 2; a += 0.4) assert.ok(Math.abs(heightAt(x + Math.cos(a) * 3.5, z + Math.sin(a) * 3.5) - h) < 0.01);
    slopes().forEach((s, i) => assert.ok(s - natural[i] < 0.06, `extra slope ${s - natural[i]}`));
  } finally { shapeGround({}); }
});

test('the ground walked on follows a reshaping, and its undoing', () => {
  const x = passX(PASS.col), z = PASS.col + 2;
  const natural = groundHeight(x, z);
  shapeGround({ pads: [{ x, z: PASS.col, r: 4, fade: 12 }] });
  try {
    assert.ok(Math.abs(groundHeight(x, z) - natural) > 0.1, 'the pad shows under the feet');
  } finally { shapeGround({}); }
  assert.equal(groundHeight(x, z), natural);
});
