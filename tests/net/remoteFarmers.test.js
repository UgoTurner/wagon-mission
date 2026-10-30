import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRemoteFarmers } from '../../src/net/remoteFarmers.js';

function fakeWagon() {
  const log = [];
  return {
    log,
    grab(kind, slot) { const g = { kind, slot, drive: 0, steer: 0, sprint: false }; log.push(['grab', kind, slot]); return g; },
    release(g) { log.push(['release', g.kind]); },
    handPoints: () => [],
    gripPoint: () => ({ x: 0, z: 0, yaw: 0 }),
  };
}
const makeCharacter = () => ({ root: { position: { set() {} }, rotation: {} }, update() {}, setSkin() {}, setName() {}, dispose() {} });
const anim = { speed: 0, grounded: true, sprint: false, verticalSpeed: 0, pose: null, effort: 0, dir: 1 };
const pose = (grip) => ({ x: 0, y: 0, z: 0, facing: 0, anim, grip });

function setup(isHost = true) {
  const wagon = fakeWagon();
  const remote = createRemoteFarmers({ wagon, isHost: () => isHost, makeCharacter });
  remote.upsert('g1', { name: 'G', skin: 'farmer' });
  return { wagon, remote };
}

test('a gripping pose grabs the wagon once and copies the drive', () => {
  const { wagon, remote } = setup();
  remote.receivePose('g1', 0, pose({ kind: 'push', slot: 0, drive: 1, steer: 0, sprint: false }));
  assert.deepEqual(wagon.log, [['grab', 'push', 0]]);
  assert.equal(remote.gripOf('g1').drive, 1);
  remote.receivePose('g1', 0.05, pose({ kind: 'push', slot: 0, drive: 0, steer: 1, sprint: true }));
  assert.equal(wagon.log.length, 1);
  assert.equal(remote.gripOf('g1').drive, 0);
  assert.equal(remote.gripOf('g1').sprint, true);
});

test('changing handle releases then grabs the other one', () => {
  const { wagon, remote } = setup();
  remote.receivePose('g1', 0, pose({ kind: 'push', slot: 0, drive: 1, steer: 0, sprint: false }));
  remote.receivePose('g1', 0.05, pose({ kind: 'pull', slot: 0, drive: 1, steer: 0, sprint: false }));
  assert.deepEqual(wagon.log, [['grab', 'push', 0], ['release', 'push'], ['grab', 'pull', 0]]);
});

test('moving to the other place on the handle releases then grabs that place', () => {
  const { wagon, remote } = setup();
  remote.receivePose('g1', 0, pose({ kind: 'push', slot: 0, drive: 1, steer: 0, sprint: false }));
  remote.receivePose('g1', 0.05, pose({ kind: 'push', slot: 1, drive: 1, steer: 0, sprint: false }));
  assert.deepEqual(wagon.log, [['grab', 'push', 0], ['release', 'push'], ['grab', 'push', 1]]);
  assert.equal(remote.holds('push', 1), true);
  assert.equal(remote.holds('push', 0), false);
});

test('letting go releases', () => {
  const { wagon, remote } = setup();
  remote.receivePose('g1', 0, pose({ kind: 'push', slot: 0, drive: 1, steer: 0, sprint: false }));
  remote.receivePose('g1', 0.05, pose(null));
  assert.deepEqual(wagon.log.at(-1), ['release', 'push']);
  assert.equal(remote.gripOf('g1'), null);
});

test('guest leaves while gripping', () => {
  const { wagon, remote } = setup();
  remote.receivePose('g1', 0, pose({ kind: 'pull', slot: 0, drive: 1, steer: 0, sprint: false }));
  assert.equal(remote.count, 1);
  remote.remove('g1');
  assert.deepEqual(wagon.log.at(-1), ['release', 'pull']);
  assert.equal(remote.count, 0);
  assert.equal(remote.colliders.length, 0);
});

test('a guest never grabs its own wagon for others', () => {
  const { wagon, remote } = setup(false);
  remote.receivePose('g1', 0, pose({ kind: 'push', slot: 0, drive: 1, steer: 0, sprint: false }));
  assert.deepEqual(wagon.log, []);
});

test('poses for the world snapshot, without the message type', () => {
  const { remote } = setup();
  remote.receivePose('g1', 0, { type: 'pose', ...pose(null) });
  assert.deepEqual(remote.poses(), [{ id: 'g1', ...pose(null) }]);
  remote.receivePose('nobody', 0, pose(null));
  assert.equal(remote.poses().length, 1);
});

test('the host stops a grip whose poses stopped coming', () => {
  const { remote } = setup();
  remote.receivePose('g1', 10, pose({ kind: 'push', slot: 0, drive: 1, steer: 1, sprint: true }));
  remote.update(0.016, 10.2);
  assert.equal(remote.gripOf('g1').drive, 1);
  remote.update(0.016, 10.6);
  assert.equal(remote.gripOf('g1').drive, 0);
  assert.equal(remote.gripOf('g1').steer, 0);
});
