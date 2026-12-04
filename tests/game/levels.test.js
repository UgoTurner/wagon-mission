import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLevels } from '../../src/game/levels.js';

test('starting or restarting a level drops the crafts under way and puts its milk back', () => {
  const goal = () => ({ update: () => Infinity, burst() {}, arriveRadius: 1 });
  const levels = [0, 1].map(() => ({ def: {}, goal: goal(), start: { x: 0, z: 0, yaw: 0 } }));
  let resets = 0;
  const restocked = [];
  const lv = createLevels({
    scene: new THREE.Scene(), levels, wagon: {}, player: {}, bot: {}, items: { milk: { restock: (i) => restocked.push(i) } }, cheerers: [],
    workshop: { reset: () => { resets++; } },
  });
  lv.start(0, false);
  lv.start(1, false);
  assert.equal(resets, 2);
  assert.deepEqual(restocked, [0, 1]);
});
