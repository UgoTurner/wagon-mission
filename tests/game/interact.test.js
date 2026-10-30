import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInteractions } from '../../src/game/interact.js';

// Every item method answers "not me" and records the call; tests override what they need.
function fakeItems(log) {
  const no = (name) => (...args) => { log.push([name, ...args]); return false; };
  const item = (prefix, methods) => Object.fromEntries(methods.map((m) => [m, no(`${prefix}.${m}`)]));
  return {
    bridge: { ...item('bridge', ['interact', 'drop', 'hint', 'releaseActor']), busy: () => false },
    fire: item('fire', ['interact', 'takeBack', 'plant', 'hint', 'idleHint', 'releaseActor']),
    milk: item('milk', ['pickUp', 'drink', 'hint', 'idleHint', 'releaseActor']),
    chock: item('chock', ['interact', 'carried', 'drop', 'hint', 'releaseActor']),
    rope: item('rope', ['interact', 'hint', 'releaseActor']),
    tyres: item('tyres', ['use', 'hint', 'releaseActor']),
    pickups: item('pickups', ['take', 'hint']),
  };
}
const at = { x: 1, y: 0, z: 2 };

test('use tries pickups before the chock', () => {
  const log = [];
  const items = fakeItems(log);
  items.pickups.take = (...args) => { log.push(['pickups.take', ...args]); return true; };
  const interactions = createInteractions(items);
  assert.equal(interactions.use('a', at, 0), true);
  assert.deepEqual(log, [['pickups.take', 'a', at]]);
});

test('two actors act on the chock: the second is refused while the first holds it', () => {
  const items = fakeItems([]);
  let holder = null;
  items.chock.carried = (actor) => holder === actor;
  items.chock.interact = (actor) => {
    if (holder && holder !== actor) return false;
    holder = actor;
    return true;
  };
  const interactions = createInteractions(items);
  assert.equal(interactions.use('host', at, 0), true);
  assert.equal(interactions.use('guest', at, 0), false);
  assert.equal(holder, 'host');
});

test('releaseActor drops everything the actor held', () => {
  const log = [];
  const interactions = createInteractions(fakeItems(log));
  interactions.releaseActor('g1', at);
  const released = log.filter(([name]) => name.endsWith('.releaseActor'));
  assert.deepEqual(released.map(([name]) => name).sort(), ['bridge', 'chock', 'fire', 'milk', 'rope', 'tyres'].map((m) => `${m}.releaseActor`));
  assert.ok(released.every(([, id, p]) => id === 'g1' && p === at));
});

test('hint follows the E order and its gates', () => {
  const rows = [
    // [what answers, holds the axe, carries the chock, expected]
    [{ 'milk.idleHint': 'drink' }, false, false, 'drink'],
    [{ 'chock.hint': 'chock', 'rope.hint': 'rope' }, false, false, 'rope'],
    [{ 'chock.hint': 'wedge', 'rope.hint': 'rope' }, false, true, 'wedge'],
    [{ 'fire.hint': 'fire', 'rope.hint': 'rope', 'fire.takeBackHint': 'take', 'milk.idleHint': 'drink', 'chock.hint': 'chock' }, true, false, 'chock'],
    [{ 'fire.hint': 'fire', 'rope.hint': 'rope', 'fire.takeBackHint': 'take', 'milk.idleHint': 'drink' }, true, false, ''],
    [{ 'chock.hint': 'chock', 'fire.takeBackHint': 'take' }, false, false, 'chock'],
    [{ 'tyres.hint': 'tyre', 'rope.hint': 'rope' }, false, false, 'tyre'],
    [{ 'pickups.hint': 'pickup', 'bridge.hint': 'bridge' }, false, false, 'pickup'],
  ];
  for (const [answers, axe, carried, expected] of rows) {
    const items = fakeItems([]);
    items.fire.takeBackHint = () => false;
    for (const [name, text] of Object.entries(answers)) {
      const [item, method] = name.split('.');
      items[item][method] = () => text;
    }
    items.bridge.busy = () => axe;
    items.chock.carried = () => carried;
    assert.equal(createInteractions(items).hint('a', at), expected, JSON.stringify(answers));
  }
});
