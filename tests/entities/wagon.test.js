import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wagonMass, wheelJams, stoneDrag, moveJams } from '../../src/entities/wagon.js';

test('the load stops growing once the four places on the handles are taken', () => {
  for (const [farmers, kg] of [[1, 120], [2, 210], [4, 390], [5, 390], [10, 390]]) assert.equal(wagonMass(farmers), kg, `${farmers} farmers`);
});

test('an untyred wheel jams on stones, a tyred one does not; tyres halve the stony drag', () => {
  for (const [tyred, rough, jams] of [[false, 0.5, true], [true, 0.9, false], [false, 0.2, false]]) assert.equal(wheelJams(tyred, rough), jams, `${tyred} ${rough}`);
  for (const [tyred, now, next, jams] of [[false, 1, 1, true], [false, 0.5, 0.6, true], [false, 1, 0.8, false], [false, 0.2, 0.25, false], [true, 1, 1, false]]) assert.equal(moveJams(tyred, now, next), jams, `${tyred} ${now}->${next}`);
  assert.equal(stoneDrag(true, 1), 1.75);
  assert.equal(stoneDrag(false, 1), 2.5);
});
