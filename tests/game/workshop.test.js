import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorkshop } from '../../src/game/workshop.js';
import { createBag } from '../../src/game/bag.js';

function setup({ nails = 2, strips = 1, tyre = 0 } = {}) {
  const bag = createBag();
  if (nails) bag.add('nails', nails);
  if (strips) bag.add('strips', strips);
  const state = { upgrades: { tyre } };
  const wagon = { root: { position: { x: 0, z: 0 } }, state, upgrade: (id) => { state.upgrades[id]++; } };
  const a = { x: 1, z: 0 }, b = { x: 0, z: 1 };
  const actors = new Map([['a', { position: a }], ['b', { position: b }]]);
  const dead = new Set();
  const workshop = createWorkshop({ wagon, bag, actors, health: { alive: (id) => !dead.has(id) } });
  return { bag, wagon, a, b, dead, actors, workshop };
}

test('a craft takes 3 s, then spends the cost and upgrades the wagon', () => {
  const { bag, wagon, workshop } = setup();
  assert.equal(workshop.start('a', 'tyre'), true);
  workshop.update(2.9);
  assert.equal(wagon.state.upgrades.tyre, 0);
  assert.equal(bag.count('nails'), 2);
  workshop.update(0.2);
  assert.equal(wagon.state.upgrades.tyre, 1);
  assert.deepEqual(bag.snapshot(), {});
  assert.equal(workshop.offers('a')[0].progress, null);
});

test('start is refused when it cannot be done', () => {
  for (const [name, arrange, id] of [
    ['unknown upgrade', () => {}, 'roof'],
    ['not enough materials', (s) => s.bag.take('nails', 3), 'tyre'],
    ['far from the wagon', (s) => { s.a.x = 9; }, 'tyre'],
    ['dead', (s) => s.dead.add('a'), 'tyre'],
    ['already at the maximum', (s) => { s.wagon.state.upgrades.tyre = 4; }, 'tyre'],
    ['headlight already fitted, for good', (s) => { ['bulb', 'flashlight', 'battery'].forEach((k) => s.bag.add(k, 1)); s.wagon.state.upgrades.headlight = 1; }, 'headlight'],
    ['already crafting', (s) => s.workshop.start('a', 'tyre'), 'tyre'],
    ['gone from the game', (s) => s.actors.delete('a'), 'tyre'],
  ]) {
    const s = setup({ nails: 4, strips: 2 });
    arrange(s);
    assert.equal(s.workshop.start('a', id), false, name);
  }
});

test('cancelling, walking away, dying, leaving or a level restart drops the job and spends nothing', () => {
  for (const [name, stop] of [
    ['cancel', (s) => s.workshop.cancel('a')],
    ['away', (s) => { s.a.x = 9; }],
    ['dead', (s) => s.dead.add('a')],
    ['left', (s) => s.workshop.releaseActor('a')],
    ['restart', (s) => s.workshop.reset()],
  ]) {
    const s = setup();
    s.workshop.start('a', 'tyre');
    s.workshop.update(1);
    stop(s);
    s.workshop.update(5);
    assert.equal(s.wagon.state.upgrades.tyre, 0, name);
    assert.equal(s.bag.count('nails'), 2, name);
  }
});

test('two crafts on the same materials: the first one done gets them, the other is told', () => {
  const { wagon, workshop } = setup();
  assert.equal(workshop.start('a', 'tyre'), true);
  workshop.update(1);
  assert.equal(workshop.start('b', 'tyre'), true);
  assert.deepEqual(workshop.offers('a')[0].others, ['b']);
  workshop.update(5);
  assert.equal(wagon.state.upgrades.tyre, 1);
  assert.equal(workshop.offers('b')[0].failed, 'taken');
  assert.equal(workshop.offers('a')[0].failed, null);
});

test('a refused press says why to the one who pressed, as the host saw it', () => {
  for (const [name, arrange, why] of [
    ['far from the wagon', (s) => { s.a.x = 9; }, 'far'],
    ['materials gone', (s) => s.bag.take('nails', 3), 'taken'],
    ['a teammate made the last one: it is off the list', (s) => { s.wagon.state.upgrades.tyre = 4; }, undefined],
    ['gone from the game', (s) => s.actors.delete('a'), null],
    ['dead', (s) => s.dead.add('a'), null],
  ]) {
    const s = setup({ nails: 4, strips: 2 });
    arrange(s);
    s.workshop.start('a', 'tyre');
    assert.equal(s.workshop.offers('a').find((o) => o.id === 'tyre')?.failed, why, name);
    if (why === null) assert.deepEqual(s.workshop.snapshot().failed, [], name);
  }
});

test('jobs under way count towards the maximum', () => {
  const { workshop } = setup({ nails: 4, strips: 2, tyre: 3 });
  assert.equal(workshop.start('a', 'tyre'), true);
  assert.equal(workshop.start('b', 'tyre'), false);
});

test('offers describe each upgrade for the screen', () => {
  const { workshop } = setup({ nails: 3, strips: 0, tyre: 2 });
  assert.deepEqual(workshop.offers('a'), [{
    id: 'tyre', name: 'Tires', done: 'fitted', level: 2, max: 4,
    cost: [{ kind: 'nails', name: 'Clous', need: 2, have: 3 }, { kind: 'strips', name: 'Caoutchouc', need: 1, have: 0 }],
    canMake: false, progress: null, others: [], failed: null,
  }, {
    id: 'headlight', name: 'Headlight', done: 'installed', level: 0, max: 1,
    cost: [{ kind: 'bulb', name: 'Ampoule', need: 1, have: 0 }, { kind: 'flashlight', name: 'Vieille lampe torche', need: 1, have: 0 }, { kind: 'battery', name: 'Batterie', need: 1, have: 0 }],
    canMake: false, progress: null, others: [], failed: null,
  }]);
});

test('a guest shows the host\'s jobs from the snapshot and never runs them', () => {
  const host = setup(), guest = setup();
  host.workshop.start('a', 'tyre');
  host.workshop.update(1.5);
  guest.workshop.setRemote(true);
  guest.workshop.applySnapshot(host.workshop.snapshot());
  assert.equal(guest.workshop.offers('a')[0].progress, 0.5);
  guest.workshop.update(5);
  assert.equal(guest.wagon.state.upgrades.tyre, 0);
  guest.workshop.applySnapshot({ jobs: [{ actor: 'a', upgrade: 'roof', t: 1 }, { actor: 3, upgrade: 'tyre', t: 1 }, null], failed: 'x' });
  assert.equal(guest.workshop.offers('a')[0].progress, null);
  host.workshop.cancel('a');
  host.a.x = 9;
  host.workshop.start('a', 'tyre');
  guest.workshop.applySnapshot(host.workshop.snapshot());
  assert.equal(guest.workshop.offers('a')[0].failed, 'far');
});

test('a finished upgrade leaves the workshop list', () => {
  const { workshop } = setup({ tyre: 4 });
  assert.deepEqual(workshop.offers('a').map((o) => o.id), ['headlight']);
});
