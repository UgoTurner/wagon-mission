import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBag } from '../../src/game/bag.js';
import { UPGRADES } from '../../src/game/catalog.js';

const TYRE_COST = UPGRADES.tyre.cost;

test('take more than held fails and changes nothing', () => {
  const bag = createBag();
  bag.add('matches', 2);
  assert.equal(bag.take('matches', 3), false);
  assert.equal(bag.count('matches'), 2);
  assert.equal(bag.take('matches', 1), true);
  assert.equal(bag.count('matches'), 1);
});

test('a tyre costs 2 nails and 1 strip, all or nothing', () => {
  const bag = createBag();
  bag.add('nails', 1);
  bag.add('strips', 1);
  assert.equal(bag.has(TYRE_COST), false);
  assert.equal(bag.spend(TYRE_COST), false);
  assert.equal(bag.count('nails'), 1);
  bag.add('nails', 1);
  assert.equal(bag.spend(TYRE_COST), true);
  assert.deepEqual(bag.snapshot(), {});
});

test('snapshot round-trip ignores unknown kinds and bad counts', () => {
  const a = createBag();
  a.add('matches', 4);
  a.add('strips', 2);
  const b = createBag();
  b.applySnapshot(a.snapshot());
  assert.deepEqual(b.snapshot(), a.snapshot());
  b.applySnapshot({ matches: -1, nails: 1.5, strips: 3, gold: 9 });
  assert.deepEqual(b.snapshot(), { strips: 3 });
  assert.equal(b.count('gold'), 0);
});

test('materials lists what the team holds, without the matches nor the empty kinds', () => {
  const bag = createBag();
  bag.add('matches', 2);
  bag.add('strips', 1);
  assert.deepEqual(bag.materials(), [{ kind: 'strips', count: 1 }]);
  bag.take('strips', 1);
  assert.deepEqual(bag.materials(), []);
});
