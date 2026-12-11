import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../../src/levels/index.js';
import { MATERIALS, UPGRADES } from '../../src/game/catalog.js';

test('the journey holds just enough materials for every upgrade at its maximum', () => {
  const need = Object.fromEntries(Object.keys(MATERIALS).map((k) => [k, 0]));
  for (const { cost, max } of Object.values(UPGRADES)) for (const [k, n] of Object.entries(cost)) need[k] += n * max;
  const found = Object.fromEntries(Object.keys(MATERIALS).map((k) => [k, 0]));
  for (const level of LEVELS) for (const find of level.finds ?? []) for (const k of Object.keys(MATERIALS)) found[k] += find[k] ?? 0;
  assert.deepEqual(found, need);
});
