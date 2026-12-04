import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInteractions, DROP_KEY } from '../../src/game/interact.js';

// Every item method answers "not me" and records the call; tests override what they need.
function fakeItems(log) {
  const no = (name) => (...args) => { log.push([name, ...args]); return false; };
  const item = (prefix, methods) => Object.fromEntries(methods.map((m) => [m, no(`${prefix}.${m}`)]));
  return {
    bridge: { ...item('bridge', ['interact', 'drop', 'hint', 'releaseActor']), busy: () => false },
    fire: item('fire', ['interact', 'light', 'takeBack', 'plant', 'hint', 'lightHint', 'idleHint', 'releaseActor']),
    milk: item('milk', ['pickUp', 'drink', 'hint', 'idleHint', 'releaseActor']),
    chock: item('chock', ['interact', 'carried', 'drop', 'hint', 'releaseActor']),
    rope: { ...item('rope', ['interact', 'hint', 'releaseActor']), state: 'ground' },
    workshop: item('workshop', ['releaseActor']),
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
  assert.deepEqual(log.filter(([name]) => name !== 'chock.carried'), [['pickups.take', 'a', at]]);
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
  assert.deepEqual(released.map(([name]) => name).sort(), ['bridge', 'chock', 'fire', 'milk', 'rope', 'workshop'].map((m) => `${m}.releaseActor`));
  assert.ok(released.every(([, id, p]) => id === 'g1' && p === at));
});

test('each bag key uses its own item, and only while the hands are free or it is carried', () => {
  const rows = [
    // [key, holds the axe, carries the chock, rope state, expected call]
    [1, false, false, 'ground', 'fire.light'],
    [1, true, false, 'ground', null],
    [2, false, false, 'ground', null],
    [3, false, false, 'tied', 'rope.interact'],
    [3, false, false, 'ground', null],
    [4, false, true, 'ground', 'chock.interact'],
    [4, false, false, 'ground', null],
    [5, false, false, 'ground', 'milk.drink'],
    [7, false, false, 'ground', null],
  ];
  for (const [key, axe, carried, ropeState, expected] of rows) {
    const log = [];
    const items = fakeItems(log);
    items.bridge.busy = () => axe;
    items.chock.carried = () => carried;
    items.rope.state = ropeState;
    createInteractions(items).use('a', at, 0, key);
    const called = log.map(([name]) => name).filter((n) => !n.endsWith('.carried'));
    assert.deepEqual(called.at(-1) ?? null, expected, `key ${key}`);
    assert.ok(!called.some((n) => ['pickups.take', 'bridge.interact'].includes(n)), `key ${key} must not run E`);
  }
});

test('E lights a branch once nothing else answers, and never puts down or drinks', () => {
  const rows = [
    // [holds the axe, what answers, expected last answer]
    [false, ['fire.light'], 'fire.light'],
    [true, ['fire.light'], null],
    [false, ['chock.interact', 'fire.light'], 'chock.interact'],
    [false, ['bridge.drop', 'milk.drink', 'fire.plant'], null],
  ];
  for (const [axe, answers, expected] of rows) {
    const log = [];
    const items = fakeItems(log);
    for (const name of answers) {
      const [item, method] = name.split('.');
      items[item][method] = (...args) => { log.push([name, ...args]); return true; };
    }
    items.bridge.busy = () => axe;
    assert.equal(createInteractions(items).use('a', at, 0), expected !== null, JSON.stringify({ axe, answers }));
    const called = log.map(([name]) => name).filter((n) => answers.includes(n));
    assert.deepEqual(called, expected ? [expected] : [], JSON.stringify({ axe, answers }));
  }
});

test('G puts down the last thing picked up, then the one before', () => {
  const items = fakeItems([]);
  const has = new Set();
  items.chock.carried = () => has.has('chock');
  items.chock.interact = () => { has.add('chock'); return true; };
  items.chock.drop = () => has.delete('chock');
  items.milk.carried = () => has.has('milk');
  items.milk.pickUp = () => !has.has('milk') && !!has.add('milk');
  items.milk.drop = () => has.delete('milk');
  const interactions = createInteractions(items);
  assert.equal(interactions.use('a', at, 0, DROP_KEY), false, 'nothing carried');
  interactions.use('a', at, 0);
  assert.deepEqual([...has], ['milk']);
  interactions.use('a', at, 0);
  assert.deepEqual([...has], ['milk', 'chock']);
  assert.equal(interactions.actions('a', at).drop, 'chock');
  assert.equal(interactions.use('a', at, 0, DROP_KEY), true);
  assert.deepEqual([...has], ['milk']);
  assert.equal(interactions.actions('a', at).drop, 'milk');
  assert.equal(interactions.use('a', at, 0, DROP_KEY), true);
  assert.equal(interactions.actions('a', at).drop, null);
});

test('actions: only what a key would do here, E first, then the bag items that could also be used', () => {
  const line = (key, text) => ({ key, text });
  const rows = [
    // [what answers, holds (torch, axe, plank or nothing), rope state and holder, expected lines, busy]
    [{}, null, ['ground', null], [], ''],
    [{ 'fire.lightHint': 'need matches', 'bridge.hint': 'hands full' }, null, ['ground', null], [], ''],
    [{ 'rope.hint': 'E : pick rope', 'chock.hint': 'E : pick chock' }, null, ['ground', null], [line('E', 'pick rope')], ''],
    [{ 'fire.lightHint': '1 : light' }, null, ['ground', null], [line('E', 'light')], ''],
    [{ 'pickups.hint': 'E : pickup', 'milk.hint': 'E : pick milk', 'fire.lightHint': '1 : light' }, null, ['ground', null],
      [line('E', 'pickup'), line('1', 'light')], ''],
    [{ 'rope.hint': 'E : tie', 'chock.carried': true, 'chock.hint': 'E : wedge' }, null, ['carried', 'a'],
      [line('E', 'tie'), line('4', 'wedge')], ''],
    [{ 'bridge.hint': 'E : chop', 'fire.lightHint': '1 : light', 'rope.hint': 'E : tie' }, 'axe', ['carried', 'a'], [line('E', 'chop')], ''],
    [{ 'fire.handHint': 'E : mount', 'fire.hint': 'E : matches' }, 'torch', ['ground', null], [line('E', 'mount')], ''],
    [{ 'rescue.hint': 'helping A', 'milk.hint': 'E : pick milk' }, null, ['ground', null], [line('E', 'pick milk')], 'helping A'],
  ];
  for (const [answers, holds, [ropeState, ropeHolder], lines, busy] of rows) {
    const items = fakeItems([]);
    items.rescue = { interact: () => false, hint: () => '' };
    for (const [name, value] of Object.entries(answers)) {
      const [item, method] = name.split('.');
      items[item][method] = () => value;
    }
    items.bridge.busy = () => holds === 'axe' || holds === 'plank';
    items.bridge.holdingAxe = () => holds === 'axe';
    items.fire.holding = () => holds === 'torch';
    Object.assign(items.rope, { state: ropeState, holder: ropeHolder });
    const got = createInteractions(items).actions('a', at);
    assert.deepEqual({ lines: got.lines, busy: got.busy, hand: got.hand }, { lines, busy, hand: holds }, JSON.stringify(answers));
  }
});
