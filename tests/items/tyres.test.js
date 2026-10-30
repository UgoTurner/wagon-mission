import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTyres } from '../../src/items/tyres.js';
import { createBag } from '../../src/game/bag.js';

function setup(nails = 2, strips = 1) {
  const bag = createBag();
  bag.add('nails', nails);
  if (strips) bag.add('strips', strips);
  const state = { tyres: [false, false, false, false] };
  const wagon = { state, wheelPositions: () => [{ x: 0, z: 0 }, { x: 2, z: 0 }, { x: 0, z: 3 }, { x: 2, z: 3 }], fitTyre: (i) => { state.tyres[i] = true; } };
  const at = { x: 0.5, z: 0.2 };
  const actors = new Map([['a', { position: at }]]);
  return { bag, wagon, at, tyres: createTyres({ wagon, bag, actors }) };
}

test('a fit takes 3 s, then spends the materials and tyres the nearest wheel', () => {
  const { bag, wagon, at, tyres } = setup();
  assert.equal(tyres.use('a', at), true);
  tyres.update(2.9);
  assert.deepEqual(wagon.state.tyres, [false, false, false, false]);
  tyres.update(0.2);
  assert.deepEqual(wagon.state.tyres, [true, false, false, false]);
  assert.deepEqual(bag.snapshot(), { matches: 0, nails: 0, strips: 0 });
  assert.equal(tyres.fitting('a'), false);
});

test('no fit without the materials, nor far from a wheel', () => {
  assert.equal(setup(1, 1).tyres.use('a', { x: 0, z: 0 }), false);
  const far = setup();
  assert.equal(far.tyres.use('a', { x: 9, z: 9 }), false);
  assert.match(setup(1, 0).tyres.hint('a', { x: 0, z: 0 }), /you have 1 nails, 0 strips/);
});

test('moving away cancels the fit and keeps the materials', () => {
  const { bag, wagon, at, tyres } = setup();
  tyres.use('a', at);
  at.x += 1.5;
  tyres.update(5);
  assert.equal(wagon.state.tyres[0], false);
  assert.equal(bag.count('nails'), 2);
});

test('the fit progress survives a snapshot round trip', () => {
  const { at, tyres } = setup();
  tyres.use('a', at);
  tyres.update(1);
  const guest = setup().tyres;
  guest.applySnapshot(tyres.snapshot());
  assert.equal(guest.fitting('a'), true);
  assert.equal(guest.hint('a', at), 'Fitting the tyre…');
});
