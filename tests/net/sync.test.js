import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSync } from '../../src/net/sync.js';
import { MSG } from '../../src/net/protocol.js';
import { createActors } from '../../src/net/actors.js';

const anim = { speed: 0, grounded: true, sprint: false, verticalSpeed: 0, pose: null, effort: 0, dir: 1 };
const levelsSnap = { index: 0, time: 0, started: false, done: false, advanceIn: 0 };
const world = (x, z) => ({ type: MSG.WORLD, t: 0, wagon: { x, z, yaw: 0, v: 0, steer: 0, bar: 0, mass: 210, fall: null }, levels: levelsSnap, clock: 0.4, farmers: [] });

function setup({ role = 'guest', items = {}, lastPose = () => null } = {}) {
  const handlers = {};
  const calls = [];
  const session = {
    role, selfId: 'me', code: 'ABCDE', players: [{ id: 'h', name: 'H', skin: 's', host: true }, { id: 'me', name: 'M', skin: 's', host: false }],
    on: (ev, fn) => { handlers[ev] = fn; }, setSnapshotSource() {}, send() {}, broadcast() {},
  };
  const spawns = [];
  const sync = createSync({
    session,
    wagon: { setRemote() {}, applySnapshot() {}, snapshot: () => ({}) },
    levels: { setRemote() {}, applySnapshot() {}, snapshot: () => levelsSnap },
    dayNight: { time: 0 },
    player: { spawn: (x, z) => spawns.push([Math.round(x), Math.round(z)]), position: { x: 0, y: 0, z: 0 }, anim, grip: null, haul: null, facing: 0 },
    bot: { release() {} },
    remote: { upsert() {}, remove: (id) => calls.push(['remove', id]), ids: () => [], receivePose() {}, update() {}, poses: () => [], lastPose },
    actors: createActors(),
    interactions: { use: (...a) => calls.push(['use', ...a]), releaseActor: (...a) => calls.push(['release', ...a]) },
    items,
    setFarmers() {}, onHostLost() {},
  });
  return { sync, spawns, calls, handlers, receive: (m, from = 'h') => handlers.message(m, from) };
}

test('a guest is brought back behind the wagon when the host restarts the level', () => {
  const { sync, spawns, receive } = setup();
  sync.begin(world(0, 0));
  assert.equal(spawns.length, 1);
  receive(world(0, 1));
  assert.equal(spawns.length, 1);
  receive(world(0, 40));
  assert.equal(spawns.length, 2);
  assert.equal(spawns[1][1], 37);
});

test('the host runs a guest\'s E only near where its last pose put it', () => {
  const { calls, receive } = setup({ role: 'host', lastPose: (id) => (id === 'g1' ? { x: 10, y: 0, z: 10 } : null) });
  receive({ type: MSG.ACT, x: 11, y: 0, z: 11, facing: 1 }, 'g1');
  receive({ type: MSG.ACT, x: 20, y: 0, z: 10, facing: 1 }, 'g1');
  receive({ type: MSG.ACT, x: 0, y: 0, z: 0, facing: 1 }, 'nobody');
  assert.deepEqual(calls.map(([kind, id]) => [kind, id]), [['use', 'g1']]);
  assert.equal(calls[0][3], 1);
});

test('a guest leaving drops what it held where it last stood', () => {
  const { calls, handlers } = setup({ role: 'host', lastPose: () => ({ x: 3, y: 1, z: 4, facing: 0 }) });
  handlers.left('g1');
  assert.deepEqual(calls, [['release', 'g1', { x: 3, y: 1, z: 4 }], ['remove', 'g1']]);
});

test('a guest applies each item state on its own: a missing or broken one does not stop the others', () => {
  const applied = [];
  const item = (name, fail = false) => ({ snapshot: () => ({}), setRemote() {}, applySnapshot: (s) => { if (fail) throw new Error('bad'); applied.push([name, s]); } });
  const { sync, receive } = setup({ items: { chock: item('chock'), bridge: item('bridge', true), rope: item('rope'), milk: item('milk') } });
  sync.begin(world(0, 0));
  const warn = console.warn;
  console.warn = () => {};
  try { receive({ ...world(0, 0), items: { chock: { state: 'ground' }, bridge: {}, milk: 'nope' } }); } finally { console.warn = warn; }
  assert.deepEqual(applied, [['chock', { state: 'ground' }]]);
});
