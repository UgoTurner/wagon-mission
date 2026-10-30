import { MSG } from './protocol.js';
import { MAX_PLAYERS } from './session.js';
import { createBuffer } from './interp.js';

const RATE = 0.05;
// A guest's E press further than this from where its last pose put it is not believed.
const ACT_REACH = 3;
const now = () => performance.now() / 1000;

// Runs the online game each frame. The host simulates and broadcasts the world; a guest moves its own
// farmer, sends its pose and plays the host's world back. Items are the host's too: a guest's E goes to
// the host, which runs it and sends every item's state back in the world.
// items: { name: module with snapshot() / applySnapshot(s) / optional setRemote(on) }.
export function createSync({ session, wagon, levels, dayNight, player, bot, remote, actors, interactions, items, setFarmers, onHostLost }) {
  const wagonBuffer = createBuffer();
  let sendIn = 0, botActive = true, hostLost = false;

  const ownPose = () => {
    const g = player.grip, h = player.haul;
    const pose = {
      x: player.position.x, y: player.position.y, z: player.position.z, facing: player.facing,
      anim: { ...player.anim }, grip: g ? { kind: g.kind, slot: g.slot, drive: g.drive, steer: g.steer, sprint: g.sprint, power: g.power ?? 1 } : null,
    };
    if (h) pose.haul = { x: h.x, y: h.y, sprint: h.sprint, power: h.power };
    return pose;
  };
  const itemsSnapshot = () => Object.fromEntries(Object.entries(items).map(([k, m]) => [k, m.snapshot()]));
  const world = () => ({
    type: MSG.WORLD, t: now(), wagon: wagon.snapshot(), levels: levels.snapshot(), clock: dayNight.time,
    farmers: [...remote.poses(), { id: session.selfId, ...ownPose() }],
    items: itemsSnapshot(),
  });

  // The protocol only checks that items is an object: each part is applied on its own, so one bad or
  // missing part (an older host) leaves the others working.
  function applyItems(snaps) {
    if (!snaps) return;
    for (const [k, m] of Object.entries(items)) {
      const s = snaps[k];
      if (typeof s !== 'object' || s === null) continue;
      try { m.applySnapshot(s); } catch (e) { console.warn(`Bad ${k} state from the host`, e); }
    }
  }

  // Everyone in the roster but us gets a farmer; anyone gone loses theirs.
  function syncRoster(players) {
    const others = players.filter((p) => p.id !== session.selfId);
    for (const p of others) remote.upsert(p.id, p);
    for (const id of remote.ids()) if (!others.some((p) => p.id === id)) remote.remove(id);
    // The bot steps aside as soon as a colleague is in, so each farmer still has the same work.
    const alone = players.length <= 1;
    if (botActive !== alone) {
      botActive = alone;
      if (!alone) bot.release();
    }
    setFarmers(players.length + (botActive ? 1 : 0));
  }

  // In just behind the wagon, a little to the side.
  function spawnByWagon(w) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = w.x - Math.sin(w.yaw) * 2.8 + Math.cos(w.yaw) * side, z = w.z - Math.cos(w.yaw) * 2.8 - Math.sin(w.yaw) * side;
    player.spawn(x, z, w.x, w.z, true);
  }

  let lastWagon = null;
  function applyWorld(m, t) {
    // The host restarted the level (R, or the wagon went in the river): come along to the start.
    if (lastWagon && Math.hypot(m.wagon.x - lastWagon.x, m.wagon.z - lastWagon.z) > 5) spawnByWagon(m.wagon);
    lastWagon = m.wagon;
    wagonBuffer.push(t, m.wagon);
    levels.applySnapshot(m.levels);
    dayNight.time = m.clock;
    applyItems(m.items);
    for (const f of m.farmers) if (f.id !== session.selfId) remote.receivePose(f.id, t, f);
  }

  // A guest's E press, run here as that guest's actor.
  function act(from, m) {
    const last = remote.lastPose(from);
    if (!last || Math.hypot(m.x - last.x, m.y - last.y, m.z - last.z) > ACT_REACH) return;
    interactions.use(from, m, m.facing);
  }

  // Whatever a leaving guest held drops where they last stood.
  function left(id) {
    const last = remote.lastPose(id) ?? actors.get(id)?.position;
    if (session.role === 'host' && last) interactions.releaseActor(id, { x: last.x, y: last.y, z: last.z });
    remote.remove(id);
  }

  session.on('roster', syncRoster);
  session.on('left', left);
  session.on('message', (m, from) => {
    if (session.role === 'host' && m.type === MSG.POSE) remote.receivePose(from, now(), m);
    else if (session.role === 'host' && m.type === MSG.ACT) act(from, m);
    else if (session.role === 'guest' && m.type === MSG.WORLD) applyWorld(m, now());
  });
  session.on('hostLost', () => { hostLost = true; onHostLost(); });
  session.setSnapshotSource(world);

  // Online the local farmer is known by its player id. Anything it held as the solo actor is put down
  // first, so no item keeps a holder nobody plays.
  function becomeSelf() {
    const solo = actors.self, local = actors.get(solo);
    if (solo === session.selfId) return;
    interactions.releaseActor(solo, player.position);
    actors.remove(solo);
    actors.setSelf(session.selfId);
    if (local) actors.set(session.selfId, local);
  }

  // Called once host() or join() succeeded; a guest gets the world it joined.
  function begin(snapshot) {
    becomeSelf();
    syncRoster(session.players);
    if (session.role !== 'guest') return;
    wagon.setRemote(true);
    levels.setRemote(true);
    for (const m of Object.values(items)) m.setRemote?.(true);
    bot.release();
    botActive = false;
    applyWorld(snapshot, now());
    spawnByWagon(snapshot.wagon);
  }

  function update(dt) {
    const t = now();
    if (session.role === 'guest') {
      const s = wagonBuffer.sample(t);
      if (s) wagon.applySnapshot(s.a.state, s.b.state, s.k);
    }
    remote.update(dt, t);
    if (session.role === 'solo') return;
    sendIn -= dt;
    if (sendIn > 0) return;
    sendIn = RATE;
    if (session.role === 'host') session.broadcast(world());
    else session.send({ type: MSG.POSE, ...ownPose() });
  }

  // E pressed here: the host (or solo) runs it, a guest asks the host.
  function use(pos, facing) {
    if (session.role === 'guest') session.send({ type: MSG.ACT, x: pos.x, y: pos.y, z: pos.z, facing });
    else interactions.use(actors.self, pos, facing);
  }

  // Run by whoever runs the wagon, after the farmers moved: the rope's force from its holder's haul,
  // be it this player or a guest (from that guest's pose).
  function pullRope() {
    const rope = items.rope;
    if (!rope || session.role === 'guest' || rope.state !== 'pulley') return;
    const id = rope.holder;
    if (id === actors.self) {
      const h = player.haul;
      if (h) rope.pullFrom(player.position, h, h.sprint, h.power);
      return;
    }
    const p = remote.hauling(id, now());
    if (p) rope.pullFrom(p, p.haul, p.haul.sprint, p.haul.power);
  }

  return {
    begin, update, use, pullRope,
    get botActive() { return botActive; },
    get status() {
      if (hostLost) return 'Host left the game · back to the lobby…';
      const n = `${session.players.length}/${MAX_PLAYERS}`;
      if (session.role === 'host') return `Hosting · code ${session.code} · ${n}`;
      if (session.role !== 'guest') return '';
      return wagonBuffer.stale(now()) ? `Host paused… · ${session.code}` : `In game ${session.code} · ${n}`;
    },
  };
}
