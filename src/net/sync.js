import { MSG } from './protocol.js';
import { MAX_PLAYERS } from './session.js';
import { createBuffer } from './interp.js';

const RATE = 0.05;
// A guest's E press further than this from where its last pose put it is not believed.
const ACT_REACH = 3;
const now = () => performance.now() / 1000;
// The host talks to nine guests twenty times a second, in text: a tenth of a millimetre is plenty,
// and writes a number in half the characters.
const trim = (v) => {
  if (typeof v === 'number') return Math.round(v * 1e4) / 1e4;
  if (Array.isArray(v)) return v.map(trim);
  if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = trim(v[k]); return o; }
  return v;
};
// What has not changed is still sent again this often, in case a guest missed something.
const RESEND = 2;

// Runs the online game each frame. The host simulates and broadcasts the world; a guest moves its own
// farmer, sends its pose and plays the host's world back. Items are the host's too: a guest's E goes to
// the host, which runs it and sends every item's state back in the world.
// items: { name: module with snapshot() / applySnapshot(s) / optional setRemote(on) }.
export function createSync({ session, wagon, levels, dayNight, player, bot, remote, actors, interactions, items, health, wolves, onHostLost, onVote = () => {} }) {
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
  // The whole world: what a guest joining is given.
  const world = () => trim({
    type: MSG.WORLD, t: now(), wagon: wagon.snapshot(), levels: levels.snapshot(), clock: dayNight.time,
    farmers: [...remote.poses(), { id: session.selfId, ...ownPose() }],
    items: itemsSnapshot(),
    health: health?.snapshot(),
    wolves: wolves?.snapshot(),
  });
  // The world as sent every tick: what moves all the time in full, but an item's state or the health
  // bars only when they changed (the link is reliable and ordered, so nothing is lost in between).
  const lastSent = new Map();
  let resendIn = 0;
  function changed(key, value) {
    const text = JSON.stringify(value);
    if (resendIn > 0 && lastSent.get(key) === text) return false;
    lastSent.set(key, text);
    return true;
  }
  function worldTick() {
    const w = world(), parts = {};
    for (const [k, s] of Object.entries(w.items)) if (changed(`item:${k}`, s)) parts[k] = s;
    w.items = parts;
    if (w.health && !changed('health', w.health)) delete w.health;
    if (resendIn <= 0) resendIn = RESEND;
    return w;
  }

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
    players.forEach((p) => health?.join(p.id));
    health?.ids().forEach((id) => { if (!players.some((p) => p.id === id)) health.leave(id); });
    const others = players.filter((p) => p.id !== session.selfId);
    for (const p of others) remote.upsert(p.id, p);
    for (const id of remote.ids()) if (!others.some((p) => p.id === id)) remote.remove(id);
    // The bot steps aside as soon as a colleague is in, so each farmer still has the same work.
    const alone = players.length <= 1;
    if (botActive !== alone) {
      botActive = alone;
      if (!alone) bot.release();
    }
  }

  // In just behind the wagon, each player on a spot of their own: rows of four, by their place in the game.
  function spawnByWagon(w) {
    const place = Math.max(0, session.players.findIndex((p) => p.id === session.selfId));
    const side = ((place % 4) - 1.5) * 0.9, back = 2.8 + Math.floor(place / 4) * 1.1;
    const x = w.x - Math.sin(w.yaw) * back + Math.cos(w.yaw) * side, z = w.z - Math.cos(w.yaw) * back - Math.sin(w.yaw) * side;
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
    if (m.health) health?.applySnapshot(m.health);
    if (m.wolves) wolves?.applySnapshot(m.wolves, t);
    for (const f of m.farmers) if (f.id !== session.selfId) remote.receivePose(f.id, t, f);
  }

  // A guest's E or bag key press, run here as that guest's actor.
  function act(from, m) {
    const last = remote.lastPose(from);
    if (!last || Math.hypot(m.x - last.x, m.y - last.y, m.z - last.z) > ACT_REACH) return;
    interactions.use(from, m, m.facing, m.key ?? 0);
  }

  // The workshop reads the crafter's own position: nothing to check here.
  function crafting(from, m) {
    if (m.cancel) items.workshop?.cancel(from);
    else items.workshop?.start(from, m.upgrade);
  }
  const craftRequest = (m) => {
    if (session.role === 'guest') session.send({ type: MSG.CRAFT, ...m });
    else crafting(actors.self, m);
  };

  // Whatever a leaving guest held drops where they last stood.
  function left(id) {
    const last = remote.lastPose(id) ?? actors.get(id)?.position;
    if (session.role === 'host' && last) interactions.releaseActor(id, { x: last.x, y: last.y, z: last.z });
    // Nothing to drop without a position, but a workshop press must not stay in the snapshots.
    else if (session.role === 'host') items.workshop?.releaseActor(id);
    remote.remove(id);
    health?.leave(id);
  }

  session.on('roster', syncRoster);
  session.on('left', left);
  session.on('message', (m, from) => {
    if (session.role === 'host' && m.type === MSG.POSE) remote.receivePose(from, now(), m);
    else if (session.role === 'host' && m.type === MSG.ACT) act(from, m);
    else if (session.role === 'host' && m.type === MSG.VOTE) onVote(from);
    else if (session.role === 'host' && m.type === MSG.CRAFT) crafting(from, m);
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
    health?.leave(solo);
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
    resendIn -= RATE;
    if (session.role === 'host') {
      const w = worldTick();
      // A guest moves its own farmer: no need to send it back to them.
      session.broadcast((to) => ({ ...w, farmers: w.farmers.filter((f) => f.id !== to) }));
    } else session.send(trim({ type: MSG.POSE, ...ownPose() }));
  }

  // E or a bag key pressed here: the host (or solo) runs it, a guest asks the host.
  function use(pos, facing, key = 0) {
    if (session.role === 'guest') session.send({ type: MSG.ACT, x: pos.x, y: pos.y, z: pos.z, facing, key });
    else interactions.use(actors.self, pos, facing, key);
  }

  // Run by whoever runs the wagon, after the farmers moved: the rope's force from its holder's haul,
  // be it this player or a guest (from that guest's pose).
  function pullRope() {
    const rope = items.rope;
    if (!rope || session.role === 'guest' || !rope.taut) return;
    // Where a farmer on the rope stands and how they haul, or null while they do not.
    const haulOf = (id) => {
      if (id === actors.self) return player.haul && { pos: player.position, haul: player.haul };
      const p = remote.hauling(id, now());
      return p && { pos: p, haul: p.haul };
    };
    const lead = haulOf(rope.holder);
    if (lead) rope.pullFrom(lead.pos, lead.haul, lead.haul.sprint, lead.haul.power, rope.helpers.map(haulOf).filter(Boolean).map((h) => h.haul));
  }

  return {
    begin, update, use, pullRope,
    craft: (upgrade) => craftRequest({ upgrade }),
    cancelCraft: () => craftRequest({ cancel: true }),
    // R pressed here: the host counts it, a guest sends it.
    voteRestart() { if (session.role === 'guest') session.send({ type: MSG.VOTE }); else onVote(actors.self); },
    // Back in beside the wagon (a dead farmer at the next level).
    // A guest's own wagon still eases towards the host's: stand by where the host says it is.
    respawn: () => spawnByWagon(session.role === 'guest' && lastWagon ? lastWagon : wagon.snapshot()),
    get botActive() { return botActive; },
    get status() {
      if (hostLost) return 'The host left the game · back to the lobby…';
      const n = `${session.players.length}/${MAX_PLAYERS}`;
      if (session.role === 'host') return `Hosting · code ${session.code} · ${n}`;
      if (session.role !== 'guest') return '';
      return wagonBuffer.stale(now()) ? `Host paused… · ${session.code}` : `In game ${session.code} · ${n}`;
    },
  };
}
