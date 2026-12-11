import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSync } from '../../src/net/sync.js';
import { MSG } from '../../src/net/protocol.js';
import { createActors } from '../../src/net/actors.js';
import { createHealth } from '../../src/game/health.js';

const anim = { speed: 0, grounded: true, sprint: false, verticalSpeed: 0, pose: null, effort: 0, dir: 1 };
const levelsSnap = { index: 0, time: 0, started: false, done: false, advanceIn: 0 };
const world = (x, z) => ({ type: MSG.WORLD, t: 0, wagon: { x, z, yaw: 0, v: 0, steer: 0, bar: 0, mass: 210, fall: null }, levels: levelsSnap, clock: 0.4, farmers: [] });

function setup({ role = 'guest', items = {}, lastPose = () => null, poses = () => [], health, onVote } = {}) {
  const handlers = {};
  const calls = [], sent = [], broadcasts = [];
  const session = {
    role, selfId: 'me', code: 'ABCDE', players: [{ id: 'h', name: 'H', skin: 's', host: true }, { id: 'me', name: 'M', skin: 's', host: false }],
    on: (ev, fn) => { handlers[ev] = fn; }, setSnapshotSource() {}, send: (m) => { calls.push(['send', m.type]); sent.push(m); }, broadcast: (m) => broadcasts.push(m),
  };
  const spawns = [];
  const sync = createSync({
    session,
    wagon: { setRemote() {}, applySnapshot() {}, snapshot: () => ({}) },
    levels: { setRemote() {}, applySnapshot() {}, snapshot: () => levelsSnap },
    dayNight: { time: 0 },
    player: { spawn: (x, z) => spawns.push([Math.round(x), Math.round(z)]), position: { x: 0, y: 0, z: 0 }, anim, grip: null, haul: null, facing: 0 },
    bot: { release() {} },
    remote: { upsert() {}, remove: (id) => calls.push(['remove', id]), ids: () => [], receivePose() {}, update() {}, poses, lastPose },
    actors: createActors(),
    interactions: { use: (...a) => calls.push(['use', ...a]), releaseActor: (...a) => calls.push(['release', ...a]) },
    items, health, onVote,
    onHostLost() {},
  });
  return { sync, spawns, calls, sent, broadcasts, handlers, receive: (m, from = 'h') => handlers.message(m, from) };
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

test('the host runs a guest\'s E or bag key only near where its last pose put it', () => {
  const { calls, receive } = setup({ role: 'host', lastPose: (id) => (id === 'g1' ? { x: 10, y: 0, z: 10 } : null) });
  receive({ type: MSG.ACT, x: 11, y: 0, z: 11, facing: 1 }, 'g1');
  receive({ type: MSG.ACT, x: 20, y: 0, z: 10, facing: 1 }, 'g1');
  receive({ type: MSG.ACT, x: 0, y: 0, z: 0, facing: 1 }, 'nobody');
  receive({ type: MSG.ACT, x: 10, y: 0, z: 10, facing: 1, key: 3 }, 'g1');
  assert.deepEqual(calls.map(([kind, id]) => [kind, id]), [['use', 'g1'], ['use', 'g1']]);
  assert.deepEqual(calls.map((c) => [c[3], c[4]]), [[1, 0], [1, 3]]);
});

test('a guest leaving drops what it held where it last stood', () => {
  const { calls, handlers } = setup({ role: 'host', lastPose: () => ({ x: 3, y: 1, z: 4, facing: 0 }) });
  handlers.left('g1');
  assert.deepEqual(calls, [['release', 'g1', { x: 3, y: 1, z: 4 }], ['remove', 'g1']]);
  // Never seen anywhere: nothing to drop, but its workshop press must not linger.
  const cancelled = [];
  const unseen = setup({ role: 'host', items: { workshop: { releaseActor: (id) => cancelled.push(id) } } });
  unseen.handlers.left('g2');
  assert.deepEqual(cancelled, ['g2']);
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

test('a dead guest revived by a level change respawns behind the wagon', () => {
  const health = createHealth();
  const { sync, spawns, receive } = setup({ health });
  sync.begin(world(0, 0));
  receive({ ...world(0, 0), health: { h: 100, me: 0 } });
  assert.equal(health.alive('me'), false);
  const n = spawns.length;
  receive({ ...world(0, 60), health: { h: 100, me: 100 } });
  assert.equal(health.alive('me'), true);
  assert.ok(spawns.length > n);
  assert.equal(spawns.at(-1)[1], 57);
  // main.js calls this on the alive transition, while the guest's own wagon is still at the old spot.
  sync.respawn();
  assert.equal(spawns.at(-1)[1], 57);
});

test('R counts on the host, for itself or for a guest; a guest sends it to the host', () => {
  const votes = [];
  const host = setup({ role: 'host', onVote: (id) => votes.push(id) });
  host.receive({ type: MSG.VOTE }, 'g1');
  host.sync.voteRestart();
  assert.deepEqual(votes, ['g1', 'me']);
  const guest = setup({ onVote: (id) => votes.push(id) });
  guest.receive({ type: MSG.VOTE }, 'h');
  guest.sync.voteRestart();
  assert.deepEqual(votes, ['g1', 'me']);
  assert.deepEqual(guest.calls, [['send', MSG.VOTE]]);
});

test('craft requests: a guest asks the host, the host and solo run them as the asking actor', () => {
  const log = [];
  const workshop = { snapshot: () => ({}), applySnapshot() {}, setRemote() {}, start: (...a) => log.push(['start', ...a]), cancel: (...a) => log.push(['cancel', ...a]) };
  const host = setup({ role: 'host', items: { workshop } });
  host.receive({ type: MSG.CRAFT, upgrade: 'tyre' }, 'g1');
  host.receive({ type: MSG.CRAFT, cancel: true }, 'g1');
  assert.deepEqual(log, [['start', 'g1', 'tyre'], ['cancel', 'g1']]);

  log.length = 0;
  const guest = setup({ items: { workshop } });
  guest.sync.craft('tyre');
  guest.sync.cancelCraft();
  assert.deepEqual(guest.sent, [{ type: MSG.CRAFT, upgrade: 'tyre' }, { type: MSG.CRAFT, cancel: true }]);
  assert.deepEqual(log, []);

  const solo = setup({ role: 'solo', items: { workshop } });
  solo.sync.craft('tyre');
  solo.sync.cancelCraft();
  assert.deepEqual(log, [['start', 'me', 'tyre'], ['cancel', 'me']]);
});

test('the host sends an item\'s state only when it changed, and never a guest its own farmer', () => {
  let state = 'ground';
  const { sync, broadcasts } = setup({ role: 'host', items: { chock: { snapshot: () => ({ state }) } }, poses: () => [{ id: 'g1', x: 1.23456789, y: 0, z: 0, facing: 0, anim, grip: null }] });
  const tick = () => { sync.update(0.05); return broadcasts.at(-1)('g1'); };
  const first = tick();
  assert.deepEqual(first.items, { chock: { state: 'ground' } });
  assert.deepEqual(first.farmers.map((f) => f.id), ['me']);
  assert.equal(broadcasts.at(-1)('g2').farmers[0].x, 1.2346);
  assert.deepEqual(tick().items, {});
  state = 'wheel';
  assert.deepEqual(tick().items, { chock: { state: 'wheel' } });
});
