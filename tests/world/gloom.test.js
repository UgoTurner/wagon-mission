import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gloomAt, PASS } from '../../src/world/geography.js';
import { passLane } from '../../src/world/pass.js';

test('gloom is 0 outside the stones and rises along the lane to the col', () => {
  assert.equal(gloomAt(0, 0), 0);
  assert.equal(gloomAt(passLane(PASS.rocksFrom + 5), PASS.rocksFrom + 5), 0);
  assert.ok(gloomAt(passLane(PASS.col), PASS.col) > 0.9);
  let last = 0;
  for (let z = PASS.rocksFrom; z >= PASS.col; z -= 6) {
    const g = gloomAt(passLane(z), z);
    assert.ok(g >= last, `z ${z}`);
    last = g;
  }
});
