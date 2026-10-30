import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPickups } from '../../src/items/pickups.js';
import { createBag } from '../../src/game/bag.js';

function setup() {
  const bag = createBag(), healed = [];
  const spots = [{ kind: 'nails', x: 0, z: 0 }, { kind: 'strips', x: 10, z: 0 }, { kind: 'honey', x: 20, z: 0 }];
  const pickups = createPickups({ scene: { add() {} }, bag, health: { heal: (...a) => healed.push(a) }, spots });
  return { bag, healed, pickups };
}

test('E near a pickup takes it once: bag for nails and strips, health for honey', () => {
  const { bag, healed, pickups } = setup();
  assert.equal(pickups.take('a', { x: 5, z: 5 }), false);
  assert.equal(pickups.hint('a', { x: 10.5, z: 0 }), 'E: pick up a rubber strip');
  assert.equal(pickups.take('a', { x: 0.5, z: 0 }), true);
  assert.equal(pickups.take('a', { x: 0.5, z: 0 }), false);
  pickups.take('a', { x: 10, z: 0 });
  pickups.take('b', { x: 20, z: 0 });
  assert.deepEqual(bag.snapshot(), { matches: 0, nails: 1, strips: 1 });
  assert.deepEqual(healed, [['b', 40]]);
});

test('the snapshot is the ids taken and a guest applies it', () => {
  const host = setup(), guest = setup();
  host.pickups.take('a', { x: 10, z: 0 });
  assert.deepEqual(host.pickups.snapshot(), [1]);
  guest.pickups.applySnapshot(host.pickups.snapshot());
  assert.equal(guest.pickups.list[1].obj.visible, false);
  assert.equal(guest.pickups.hint('a', { x: 10, z: 0 }), '');
});
