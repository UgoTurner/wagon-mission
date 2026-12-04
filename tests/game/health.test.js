import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHealth, MAX_HEALTH, BITE, HONEY } from '../../src/game/health.js';

function setup(...ids) {
  const health = createHealth();
  const died = [];
  health.on('died', (id) => died.push(id));
  ids.forEach((id) => health.join(id));
  return { health, died };
}

test('constants', () => {
  assert.deepEqual([MAX_HEALTH, BITE, HONEY], [100, 25, 40]);
});

test('hurt clamps at 0 and fires died once', () => {
  const { health, died } = setup('a');
  for (let i = 0; i < 3; i++) health.hurt('a', BITE);
  assert.equal(health.get('a'), 25);
  assert.equal(died.length, 0);
  health.hurt('a', 500);
  health.hurt('a', BITE);
  assert.equal(health.get('a'), 0);
  assert.equal(health.alive('a'), false);
  assert.deepEqual(died, ['a']);
});

test('heal clamps at 100 and does nothing for the dead', () => {
  const { health } = setup('a', 'b');
  health.hurt('a', 50);
  health.heal('a', HONEY);
  assert.equal(health.get('a'), 90);
  health.heal('a', HONEY);
  assert.equal(health.get('a'), MAX_HEALTH);
  health.hurt('b', 100);
  health.heal('b', HONEY);
  assert.equal(health.get('b'), 0);
});

test('allDead is true only when every listed id is at 0', () => {
  const { health } = setup('a', 'b');
  assert.equal(health.allDead(['a', 'b']), false);
  health.hurt('a', 100);
  assert.equal(health.allDead(['a', 'b']), false);
  health.hurt('b', 100);
  assert.equal(health.allDead(['a', 'b']), true);
  assert.equal(health.allDead([]), false);
  assert.equal(health.allDead(['a', 'ghost']), false);
});

test('reviveAll, join and leave', () => {
  const { health } = setup('a', 'b');
  health.hurt('a', 100);
  health.hurt('b', 30);
  health.join('a');
  assert.equal(health.get('a'), 0);
  health.reviveAll();
  assert.deepEqual([health.get('a'), health.get('b')], [100, 100]);
  health.leave('b');
  assert.deepEqual(health.ids(), ['a']);
  health.hurt('b', 10);
  assert.deepEqual(health.ids(), ['a']);
});

test('snapshot round-trip, without firing died', () => {
  const { health } = setup('a', 'b');
  health.hurt('a', 100);
  health.hurt('b', 25);
  const snap = JSON.parse(JSON.stringify(health.snapshot()));
  const { health: guest, died } = setup('x');
  guest.applySnapshot(snap);
  assert.deepEqual(guest.snapshot(), { a: 0, b: 75 });
  assert.equal(guest.alive('a'), false);
  assert.equal(died.length, 0);
});
