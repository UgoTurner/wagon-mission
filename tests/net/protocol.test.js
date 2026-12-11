import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MSG, makeCode, peerIdFor, normalizeCode, inviteLink, invitedCode, validate } from '../../src/net/protocol.js';

const seeded = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

test('makeCode gives 5 chars from the alphabet, never ambiguous ones', () => {
  const random = seeded(7);
  for (let i = 0; i < 1000; i++) {
    const code = makeCode(random);
    assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/);
  }
});

test('normalizeCode', () => {
  assert.equal(normalizeCode(' ab3cd '), 'AB3CD');
  assert.equal(normalizeCode('AB0CD'), null);
  assert.equal(normalizeCode('ABCD'), null);
  assert.equal(normalizeCode(42), null);
});

test('an invite link carries the code and nothing else from the address', () => {
  const link = inviteLink('AB3CD', 'https://someone.github.io/wagon-mission/?debug&join=OLD#x');
  assert.equal(link, 'https://someone.github.io/wagon-mission/?join=AB3CD');
  assert.equal(invitedCode(new URL(link).search), 'AB3CD');
  assert.equal(invitedCode('?join=nope'), null);
  assert.equal(invitedCode(''), null);
});

test('peerIdFor', () => {
  assert.equal(peerIdFor('ab3cd'), 'wagon-mission-AB3CD');
});

const WAGON = { x: 1, z: 2, yaw: 0, v: 0, steer: 0, bar: 0, mass: 210, fall: null };
const LEVELS = { index: 0, time: 0, started: false, done: false, advanceIn: 0 };
const anim = { speed: 0, grounded: true, sprint: false, verticalSpeed: 0, pose: null, effort: 0, dir: 1 };
test('validate', () => {
  assert.equal(validate({ type: MSG.HELLO, name: 'Ugo', skin: 'farmer' }), true);
  assert.equal(validate({ type: MSG.HELLO, name: 'x'.repeat(15), skin: 'a' }), false);
  assert.equal(validate({ type: 'nope' }), false);
  assert.equal(validate(null), false);
  assert.equal(validate({ type: MSG.POSE, x: 1, y: 0, z: 2, facing: 0, anim, grip: null }), true);
  assert.equal(validate({ type: MSG.POSE, x: 'a', y: 0, z: 2, facing: 0, anim, grip: null }), false);
  assert.equal(validate({ type: MSG.POSE, x: 1, y: 0, z: 2, facing: 0, anim, grip: { kind: 'shove', slot: 0, drive: 1, steer: 0, sprint: false } }), false);
  assert.equal(validate({ type: MSG.POSE, x: 1, y: 0, z: 2, facing: 0, anim, grip: { kind: 'push', slot: 1, drive: 1, steer: 0, sprint: false } }), true);
  assert.equal(validate({ type: MSG.POSE, x: 1, y: 0, z: 2, facing: 0, anim, grip: { kind: 'push', slot: 2, drive: 1, steer: 0, sprint: false } }), false);
  assert.equal(validate({ type: MSG.REFUSED, reason: 'Game full (10/10)' }), true);
  assert.equal(validate({ type: MSG.ROSTER, players: [{ id: 'a', name: 'A', skin: 's', host: true }] }), true);
  assert.equal(validate({ type: MSG.WORLD, t: 1, wagon: WAGON, levels: LEVELS, clock: 0.3, farmers: [] }), true);
  assert.equal(validate({ type: MSG.WORLD, t: 1, wagon: WAGON, levels: LEVELS, clock: 0.3 }), false);
  assert.equal(validate({ type: MSG.WORLD, t: 1, wagon: { ...WAGON, x: NaN }, levels: LEVELS, clock: 0.3, farmers: [] }), false);
  assert.equal(validate({ type: MSG.WORLD, t: 1, wagon: WAGON, levels: { ...LEVELS, index: 1.5 }, clock: 0.3, farmers: [] }), false);
  assert.equal(validate({ type: MSG.ACT, x: 1, y: 0, z: 2, facing: 0.5 }), true);
  assert.equal(validate({ type: MSG.VOTE }), true);
  for (const [body, ok] of [[{ upgrade: 'tyre' }, true], [{ cancel: true }, true], [{ upgrade: 'roof' }, false], [{ upgrade: 3 }, false], [{ cancel: 1 }, false], [{}, false]]) {
    assert.equal(validate({ type: MSG.CRAFT, ...body }), ok, `craft ${JSON.stringify(body)}`);
  }
  assert.equal(validate({ type: MSG.ACT, x: '1', y: 0, z: 2, facing: 0.5 }), false);
  for (const [key, ok] of [[3, true], [0, true], [6, true], [7, false], [1.5, false], ['1', false]]) assert.equal(validate({ type: MSG.ACT, x: 1, y: 0, z: 2, facing: 0.5, key }), ok, `key ${key}`);
  const world = { type: MSG.WORLD, t: 1, wagon: WAGON, levels: LEVELS, clock: 0.3, farmers: [] };
  assert.equal(validate({ ...world, items: {} }), true);
  for (const [jam, ok] of [[true, true], [false, true], [1, false]]) assert.equal(validate({ ...world, wagon: { ...WAGON, jam } }), ok, `jam ${jam}`);
  for (const [upgrades, ok] of [[{ tyre: 0 }, true], [{ tyre: 4 }, true], [{}, true], [{ tyre: 5 }, false], [{ tyre: -1 }, false], [{ tyre: 1.5 }, false], [{ tyre: true }, false], [{ roof: 1 }, true], [[1], false], ['yes', false]]) {
    assert.equal(validate({ ...world, wagon: { ...WAGON, upgrades } }), ok, `upgrades ${JSON.stringify(upgrades)}`);
  }
  assert.equal(validate({ ...world, health: { a: 120 } }), false);
  assert.equal(validate({ ...world, health: { a: 50 } }), true);
  assert.equal(validate({ ...world, wolves: [{ x: 1, z: 2, yaw: 0, state: 'dance' }] }), false);
  assert.equal(validate({ ...world, wolves: [{ x: 1, z: 2, yaw: 0, state: 'lunge' }] }), true);
  assert.equal(validate({ ...world, wolves: Array(9).fill({ x: 1, z: 2, yaw: 0, state: 'prowl' }) }), false);
  const pose = { type: MSG.POSE, x: 1, y: 0, z: 2, facing: 0, anim, grip: null };
  assert.equal(validate({ ...pose, anim: { ...anim, torch: true } }), true);
  assert.equal(validate({ ...pose, anim: { ...anim, axe: 1 } }), false);
  const push = { kind: 'push', slot: 0, drive: 1, steer: 0, sprint: false };
  assert.equal(validate({ ...pose, grip: { ...push, power: 3 } }), false);
  assert.equal(validate({ ...pose, grip: { ...push, power: 1.5 } }), true);
  assert.equal(validate({ ...pose, haul: { x: 1, y: 0, sprint: false, power: 1 } }), true);
  assert.equal(validate({ ...pose, haul: { x: 1, y: 0, sprint: 0, power: 1 } }), false);
  assert.equal(validate({ ...pose, haul: { x: 1, y: 0, sprint: false, power: 3 } }), false);
  assert.equal(validate({ ...pose, haul: { x: 1, y: 0, sprint: false, power: 0.5 } }), false);
});
