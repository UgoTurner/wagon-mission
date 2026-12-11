import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPickups } from '../../src/items/pickups.js';
import { createBag } from '../../src/game/bag.js';
import { MATERIALS } from '../../src/game/catalog.js';
import { MATERIAL_MODELS } from '../../src/items/materialModels.js';

function setup(hp = 50) {
  const bag = createBag(Object.keys(MATERIALS)), healed = [];
  const spots = [{ kind: 'nails', x: 0, z: 0, level: 0 }, { kind: 'strips', x: 10, z: 0, level: 1 }, { kind: 'honey', x: 20, z: 0, level: 0 }];
  const pickups = createPickups({ scene: { add() {} }, store: bag, health: { heal: (...a) => healed.push(a), get: () => hp }, spots });
  return { bag, healed, pickups };
}

test('E near a pickup takes it once: bag for nails and strips, health for honey', () => {
  const { bag, healed, pickups } = setup();
  assert.equal(pickups.take('a', { x: 5, z: 5 }), false);
  // Materials still lying on the levels so far; honey is not one.
  assert.deepEqual([pickups.leftBehind(0), pickups.leftBehind(1)], [{ nails: 1 }, { nails: 1, strips: 1 }]);
  assert.equal(pickups.hint('a', { x: 10.5, z: 0 }), 'E: pick up a rubber strip (stored in the wagon, for the workshop)');
  assert.equal(pickups.take('a', { x: 0.5, z: 0 }), true);
  assert.equal(pickups.take('a', { x: 0.5, z: 0 }), false);
  pickups.take('a', { x: 10, z: 0 });
  pickups.take('b', { x: 20, z: 0 });
  assert.deepEqual(bag.snapshot(), { nails: 1, strips: 1 });
  assert.deepEqual(pickups.leftBehind(1), {});
  assert.deepEqual(healed, [['b', 40]]);
});

test('at full health the honey is left for later, with a hint saying why', () => {
  const { healed, pickups } = setup(100);
  assert.equal(pickups.take('a', { x: 20, z: 0 }), false);
  assert.match(pickups.hint('a', { x: 20, z: 0 }), /not hungry/);
  assert.deepEqual(healed, []);
  assert.equal(pickups.list[2].taken, false);
});

test('the snapshot is the ids taken and a guest applies it', () => {
  const host = setup(), guest = setup();
  host.pickups.take('a', { x: 10, z: 0 });
  assert.deepEqual(host.pickups.snapshot(), [1]);
  guest.pickups.applySnapshot(host.pickups.snapshot());
  assert.equal(guest.pickups.list[1].obj.visible, false);
  assert.equal(guest.pickups.hint('a', { x: 10, z: 0 }), '');
});

test('every material of the catalogue can lie on the ground', () => {
  assert.deepEqual(Object.keys(MATERIAL_MODELS), Object.keys(MATERIALS));
  for (const kind of Object.keys(MATERIALS)) assert.equal(MATERIAL_MODELS[kind]().isObject3D, true, kind);
});
