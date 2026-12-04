import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSession, MAX_PLAYERS } from '../../src/net/session.js';
import { MSG, peerIdFor } from '../../src/net/protocol.js';
import { fakeNetwork } from './fakePeer.js';

const WAGON = { x: 1, z: 2, yaw: 0, v: 0, steer: 0, bar: 0, mass: 210, fall: null };
const LEVELS = { index: 0, time: 0, started: false, done: false, advanceIn: 0 };
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const me = (name) => ({ name, skin: 'farmer' });

async function hosted(net) {
  const host = createSession({ createPeer: net.createPeer });
  host.setSnapshotSource(() => ({ hello: 'world' }));
  const { code } = await host.host(me('Host'));
  return { host, code };
}

test('host then join', async () => {
  const net = fakeNetwork();
  const { host, code } = await hosted(net);
  const guest = createSession({ createPeer: net.createPeer });
  const { id, snapshot } = await guest.join(code, me('Guest'));
  await tick();
  assert.deepEqual(snapshot, { hello: 'world' });
  assert.equal(guest.role, 'guest');
  assert.equal(guest.selfId, id);
  assert.equal(host.role, 'host');
  assert.deepEqual(host.players.map((p) => [p.name, p.host]), [['Host', true], ['Guest', false]]);
  assert.deepEqual(guest.players.map((p) => p.name), ['Host', 'Guest']);
});

test('unknown code', async () => {
  const net = fakeNetwork();
  const guest = createSession({ createPeer: net.createPeer });
  await assert.rejects(guest.join('ZZZZZ', me('Guest')), { message: 'Aucune partie avec ce code' });
  await assert.rejects(guest.join('AB0CD', me('Guest')), { message: 'Aucune partie avec ce code' });
});

test('join times out', async () => {
  const net = fakeNetwork();
  net.createPeer(peerIdFor('SXWWW')); // a peer that never answers hello
  const guest = createSession({ createPeer: net.createPeer, timeoutMs: 50 });
  await assert.rejects(guest.join('SXWWW', me('Guest')), { message: 'Impossible de joindre l’hôte (réseau bloqué ?)' });
});

test('guest past the limit refused', async () => {
  const net = fakeNetwork();
  const { host, code } = await hosted(net);
  for (let i = 1; i < MAX_PLAYERS; i++) await createSession({ createPeer: net.createPeer }).join(code, me(`G${i}`));
  await assert.rejects(createSession({ createPeer: net.createPeer }).join(code, me('Late')), { message: `Partie complète (${MAX_PLAYERS}/${MAX_PLAYERS})` });
  await tick(20);
  assert.equal(host.players.length, MAX_PLAYERS);
});

test('guest close', async () => {
  const net = fakeNetwork();
  const { host, code } = await hosted(net);
  const guest = createSession({ createPeer: net.createPeer });
  const { id } = await guest.join(code, me('Guest'));
  const left = [];
  host.on('left', (who) => left.push(who));
  guest.leave();
  await tick(20);
  assert.deepEqual(left, [id]);
  assert.equal(host.players.length, 1);
});

test('host close', async () => {
  const net = fakeNetwork();
  const { host, code } = await hosted(net);
  const guest = createSession({ createPeer: net.createPeer });
  await guest.join(code, me('Guest'));
  let lost = 0;
  guest.on('hostLost', () => lost++);
  host.leave();
  await tick(20);
  assert.equal(lost, 1);
});

test('messages flow both ways; invalid ones are dropped', async () => {
  const net = fakeNetwork();
  const { host, code } = await hosted(net);
  const guest = createSession({ createPeer: net.createPeer });
  const { id } = await guest.join(code, me('Guest'));
  const atHost = [], atGuest = [];
  host.on('message', (m, from) => atHost.push([m.type, from]));
  guest.on('message', (m) => atGuest.push(m.type));
  guest.send({ type: MSG.POSE, x: 'a' });
  const anim = { speed: 0, grounded: true, sprint: false, verticalSpeed: 0, pose: null, effort: 0, dir: 1 };
  guest.send({ type: MSG.POSE, x: 1, y: 0, z: 1, facing: 0, anim, grip: null });
  host.broadcast({ type: MSG.WORLD, t: 1, wagon: WAGON, levels: LEVELS, clock: 0.4, farmers: [] });
  await tick(20);
  assert.deepEqual(atHost, [[MSG.POSE, id]]);
  assert.deepEqual(atGuest, [MSG.WORLD]);
});

test('a silent guest is dropped (closed tab, no close event)', async () => {
  const net = fakeNetwork();
  const host = createSession({ createPeer: net.createPeer, silentAfterMs: 80 });
  const { code } = await host.host(me('Host'));
  const guest = createSession({ createPeer: net.createPeer });
  const { id } = await guest.join(code, me('Guest'));
  const left = [];
  host.on('left', (who) => left.push(who));
  net.peers.get(id).vanish();
  await tick(300);
  assert.deepEqual(left, [id]);
  assert.equal(host.players.length, 1);
  host.leave();
  guest.leave();
});

test('a silent host is lost', async () => {
  const net = fakeNetwork();
  const { host, code } = await hosted(net);
  const guest = createSession({ createPeer: net.createPeer, silentAfterMs: 80 });
  await guest.join(code, me('Guest'));
  let lost = 0;
  guest.on('hostLost', () => lost++);
  net.peers.get(peerIdFor(code)).vanish();
  await tick(300);
  assert.equal(lost, 1);
});

test('quiet but connected players stay (a tab in the background sends no game messages)', async () => {
  const net = fakeNetwork();
  const host = createSession({ createPeer: net.createPeer, silentAfterMs: 80 });
  const { code } = await host.host(me('Host'));
  const guest = createSession({ createPeer: net.createPeer, silentAfterMs: 80 });
  await guest.join(code, me('Guest'));
  let events = 0;
  host.on('left', () => events++);
  guest.on('hostLost', () => events++);
  guest.on('message', () => events++);
  await tick(400);
  assert.equal(events, 0);
  assert.equal(host.players.length, 2);
  host.leave();
  guest.leave();
});
