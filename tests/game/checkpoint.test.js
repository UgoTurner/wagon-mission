import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCheckpoint } from '../../src/game/checkpoint.js';
import { createBag } from '../../src/game/bag.js';

test('restarting a level gives back what it started with, and no more', () => {
  const bag = createBag();
  bag.add('matches', 2);
  const checkpoint = createCheckpoint({ bag });
  checkpoint.enter(3);
  bag.take('matches', 1);
  bag.add('nails', 4);
  checkpoint.enter(3);
  assert.deepEqual(bag.snapshot(), { matches: 2 });
  // Gathering again then restarting again still lands on the level's start.
  bag.add('nails', 4);
  checkpoint.enter(3);
  assert.equal(bag.count('nails'), 0);
});

test('a new level keeps what was gathered and becomes the new start', () => {
  const bag = createBag();
  const checkpoint = createCheckpoint({ bag });
  checkpoint.enter(0);
  bag.add('nails', 2);
  checkpoint.enter(1);
  bag.add('strips', 1);
  checkpoint.enter(1);
  assert.deepEqual(bag.snapshot(), { nails: 2 });
});
