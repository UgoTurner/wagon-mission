import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wagonMass, wheelJams, stoneDrag, moveJams, runsOver, tyredWheels, readUpgrades } from '../../src/entities/wagon.js';

test('the load grows with the team, half as fast once the four places on the handles are taken', () => {
  for (const [farmers, kg] of [[1, 120], [2, 210], [4, 390], [5, 435], [10, 660]]) assert.equal(wagonMass(farmers), kg, `${farmers} farmers`);
});

test('an untyred wheel jams on stones, a tyred one does not; tyres halve the stony drag', () => {
  for (const [tyred, rough, jams] of [[false, 0.5, true], [true, 0.9, false], [false, 0.2, false]]) assert.equal(wheelJams(tyred, rough), jams, `${tyred} ${rough}`);
  for (const [tyred, now, next, jams] of [[false, 1, 1, true], [false, 0.5, 0.6, true], [false, 1, 0.8, false], [false, 0.2, 0.25, false], [true, 1, 1, false]]) assert.equal(moveJams(tyred, now, next), jams, `${tyred} ${now}->${next}`);
  assert.equal(stoneDrag(true, 1), 1.75);
  assert.equal(stoneDrag(false, 1), 2.5);
  for (const [count, wheels] of [[0, [false, false, false, false]], [2, [true, true, false, false]], [4, [true, true, true, true]]]) assert.deepEqual(tyredWheels(count), wheels, `${count} tyres`);
});

test('the wagon runs over a farmer in its path, not one beside it or behind it', () => {
  // Offset from a body circle, wagon velocity (rolling back along -z at 1 m/s unless said otherwise).
  for (const [dx, dz, vx, vz, hit] of [
    [0, -1.1, 0, -1, true],
    [0.5, -0.9, 0, -1, true],
    [1.1, -0.3, 0, -1, false],
    [0.9, -0.5, 0, -1, false],
    [0, 1.1, 0, -1, false],
    [0, -1.1, 0, -0.4, false],
    [0, -2, 0, -1, false],
  ]) assert.equal(runsOver(dx, dz, vx, vz), hit, `${dx},${dz} at ${vx},${vz}`);
});

test('a guest takes the host\'s upgrade levels it knows and keeps its own for anything broken', () => {
  for (const [incoming, tyre] of [[{ tyre: 3 }, 3], [{ tyre: 5 }, 1], [{ tyre: -1 }, 1], [{ tyre: 1.5 }, 1], [{ roof: 2 }, 1], [undefined, 1]]) {
    const current = { tyre: 1 };
    readUpgrades(current, incoming);
    assert.deepEqual(current, { tyre }, JSON.stringify(incoming));
  }
});
