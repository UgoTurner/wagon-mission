import { MATERIALS, UPGRADES } from './catalog.js';

// From the centre of the wagon: enough to open it from the tailgate, where the farmers stand at a level start.
export const REACH = 3.5;

// The wagon's workshop: a farmer by the wagon crafts an upgrade from the materials in the wagon's store. The host owns the jobs
// (start() and update()); guests ask through the network and see them through the snapshot.
export function createWorkshop({ wagon, store, actors, health }) {
  // actor id -> { upgrade, t }
  const jobs = new Map();
  // actor id -> { upgrade, why }: why a press did nothing, 'taken' (a teammate used the materials or made
  // the last one) or 'far'. A guest's screen runs behind the host, so it can offer what the host refuses.
  const failed = new Map();
  let remote = false;

  const positionOf = (actor) => actors.get(actor)?.position;
  const near = (pos) => !!pos && Math.hypot(pos.x - wagon.root.position.x, pos.z - wagon.root.position.z) <= REACH;
  const alive = (actor) => health?.alive?.(actor) ?? true;
  const running = (id) => [...jobs.values()].filter((j) => j.upgrade === id).length;
  const level = (id) => wagon.state.upgrades[id] ?? 0;

  function canStart(actor, id) {
    const up = UPGRADES[id];
    return !!up && near(positionOf(actor)) && alive(actor) && !jobs.has(actor)
      && store.has(up.cost) && level(id) + running(id) < up.max;
  }

  function start(actor, id) {
    if (canStart(actor, id)) {
      failed.delete(actor);
      jobs.set(actor, { upgrade: id, t: 0 });
      return true;
    }
    const pos = positionOf(actor);
    if (UPGRADES[id] && pos && alive(actor) && !jobs.has(actor)) failed.set(actor, { upgrade: id, why: near(pos) ? 'taken' : 'far' });
    return false;
  }

  function cancel(actor) {
    jobs.delete(actor);
    failed.delete(actor);
  }

  function update(dt) {
    if (remote) return;
    for (const [actor, job] of jobs) {
      if (!near(positionOf(actor)) || !alive(actor)) { jobs.delete(actor); continue; }
      job.t += dt;
      const up = UPGRADES[job.upgrade];
      if (job.t < up.time) continue;
      jobs.delete(actor);
      if (store.spend(up.cost)) wagon.upgrade(job.upgrade);
      else failed.set(actor, { upgrade: job.upgrade, why: 'taken' });
    }
  }

  function reset() {
    jobs.clear();
    failed.clear();
  }

  function offers(actor) {
    // Once made as many times as it can be, an upgrade is off the list.
    return Object.entries(UPGRADES).filter(([id, up]) => level(id) < up.max).map(([id, up]) => {
      const mine = jobs.get(actor);
      return {
        id, name: up.name, done: up.done, level: level(id), max: up.max,
        cost: Object.entries(up.cost).map(([kind, need]) => ({ kind, name: MATERIALS[kind].name, need, have: store.count(kind) })),
        canMake: canStart(actor, id),
        progress: mine?.upgrade === id ? Math.min(1, mine.t / up.time) : null,
        others: [...jobs].filter(([who, j]) => who !== actor && j.upgrade === id).map(([who]) => who),
        failed: failed.get(actor)?.upgrade === id ? failed.get(actor).why : null,
      };
    });
  }

  const snapshot = () => ({
    jobs: [...jobs].map(([actor, j]) => ({ actor, upgrade: j.upgrade, t: j.t })),
    failed: [...failed].map(([actor, f]) => ({ actor, ...f })),
  });
  const valid = (e) => typeof e?.actor === 'string' && Object.hasOwn(UPGRADES, e.upgrade);
  function applySnapshot(s) {
    reset();
    for (const e of Array.isArray(s?.jobs) ? s.jobs : []) if (valid(e) && Number.isFinite(e.t)) jobs.set(e.actor, { upgrade: e.upgrade, t: e.t });
    for (const e of Array.isArray(s?.failed) ? s.failed : []) if (valid(e)) failed.set(e.actor, { upgrade: e.upgrade, why: e.why === 'far' ? 'far' : 'taken' });
  }

  return {
    near, start, cancel, update, reset, offers, snapshot, applySnapshot,
    releaseActor: cancel,
    setRemote: (on) => { remote = on; },
  };
}
