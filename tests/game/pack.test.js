import { test } from 'node:test';
import assert from 'node:assert/strict';
import { packSize, wolvesActive, wantedPack, scared, pickTarget, canBite } from '../../src/game/pack.js';

test('packSize grows with the players, up to 7', () => {
  for (const [players, size] of [[1, 2], [2, 3], [3, 3], [4, 4], [6, 5], [10, 7], [12, 7]]) assert.equal(packSize(players), size, `${players} players`);
});

test('wolvesActive only on a wolf level, at night or in the gloom', () => {
  for (const [state, active] of [
    [{ wolves: false, night: 1, gloom: 0 }, false],
    [{ wolves: true, night: 1, gloom: 0 }, true],
    [{ wolves: true, night: 0, gloom: 0.6 }, true],
    [{ wolves: true, night: 0.2, gloom: 0.3 }, false],
  ]) assert.equal(wolvesActive(state), active, JSON.stringify(state));
});

test('no pack outside a wolf level or with nobody alive', () => {
  assert.equal(wantedPack({ wolves: false, night: 1, gloom: 1, alive: 2 }), 0);
  assert.equal(wantedPack({ wolves: true, night: 1, gloom: 1, alive: 0 }), 0);
  assert.equal(wantedPack({ wolves: true, night: 1, gloom: 0, alive: 2 }), 3);
  assert.equal(wantedPack({ wolves: true, night: 1, gloom: 1, alive: 2, done: true }), 0);
});

test('scared by a torch within its reach: held 6 m, planted 5 m, on the wagon 4 m', () => {
  const wolf = { x: 0, z: 0 };
  for (const [torch, out] of [
    [{ x: 5.9, z: 0, where: 'hand' }, true],
    [{ x: 6.1, z: 0, where: 'hand' }, false],
    [{ x: 0, z: 4.9, where: 'ground' }, true],
    [{ x: 0, z: 5.1, where: 'ground' }, false],
    [{ x: 3.9, z: 0, where: 'cart' }, true],
    [{ x: 4.5, z: 0, where: 'cart' }, false],
  ]) assert.equal(scared(wolf, [torch]), out, JSON.stringify(torch));
  assert.equal(scared(wolf, []), false);
});

test('pickTarget takes the most exposed living player', () => {
  const players = [
    { id: 'a', x: 0, z: 0, alive: true },
    { id: 'b', x: 3, z: 0, alive: true },
    { id: 'c', x: 20, z: 0, alive: true },
    { id: 'd', x: 40, z: 0, alive: false },
  ];
  assert.equal(pickTarget(players, []), 'c');
  // Beside a torch: left alone, even when furthest from the others.
  assert.equal(pickTarget(players, [{ x: 22, z: 0, where: 'ground' }, { x: -4, z: 0, where: 'hand' }]), 'b');
  assert.equal(pickTarget(players, [{ x: 1, z: 0, where: 'hand' }, { x: 20, z: 1, where: 'cart' }]), null);
  assert.equal(pickTarget([{ id: 'a', x: 0, z: 0, alive: false }], []), null);
  assert.equal(pickTarget([{ id: 'solo', x: 0, z: 0, alive: true }], []), 'solo');
});

test('canBite within 1.5 m, once every 1.5 s', () => {
  const player = { x: 0, z: 0 };
  assert.equal(canBite({ x: 1.4, z: 0 }, player, 10), true);
  assert.equal(canBite({ x: 1.6, z: 0 }, player, 10), false);
  assert.equal(canBite({ x: 1, z: 0, lastBite: 9 }, player, 10), false);
  assert.equal(canBite({ x: 1, z: 0, lastBite: 8.5 }, player, 10), true);
});
