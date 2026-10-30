import { test } from 'node:test';
import assert from 'node:assert/strict';
import { medalFor, nextMedal } from '../../src/game/medals.js';

const par = { gold: 60, silver: 120, bronze: 180 };

test('the best medal a time earns', () => {
  for (const [time, medal] of [[30, 'gold'], [60, 'gold'], [61, 'silver'], [180, 'bronze'], [181, null]]) assert.equal(medalFor(time, par), medal, `${time} s`);
});

test('the medal still within reach and the time left for it', () => {
  assert.deepEqual(nextMedal(50, par), { medal: 'gold', left: 10 });
  assert.deepEqual(nextMedal(100, par), { medal: 'silver', left: 20 });
  assert.equal(nextMedal(200, par), null);
});
