import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canOpen, workshopEye } from '../../src/ui/workshop.js';

test('the workshop opens only for a free, living farmer by the wagon with the mouse captured', () => {
  const ok = { controls: { isLocked: true }, dead: false, grip: null, position: { x: 0, z: 0 } };
  const workshop = { near: (p) => p.x < 3 };
  for (const [name, change, expected] of [
    ['by the wagon', {}, true],
    ['holding the wagon', { grip: { kind: 'push' } }, false],
    ['dead', { dead: true }, false],
    ['mouse free', { controls: { isLocked: false } }, false],
    ['too far', { position: { x: 9, z: 0 } }, false],
  ]) assert.equal(canOpen({ ...ok, ...change }, workshop), expected, name);
});

test('the workshop camera never goes under the ground', () => {
  const flat = workshopEye({ x: 0, y: 1, z: 0 }, 0, () => 0);
  assert.ok(Math.abs(flat.y - 3.6) < 1e-9);
  const hill = workshopEye({ x: 0, y: 1, z: 0 }, 0, () => 10);
  assert.ok(Math.abs(hill.y - 10.35) < 1e-9);
});
