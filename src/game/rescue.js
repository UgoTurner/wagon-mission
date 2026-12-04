export const RESCUE_WAIT = 20;
export const RESCUE_HOLD = 3;
export const RESCUE_REACH = 2;
export const RESCUE_HEALTH = 50;

// A fallen farmer gets back up: a teammate stays RESCUE_HOLD seconds beside them after pressing E,
// or after RESCUE_WAIT they come back by the wagon on their own. The host runs it; guests apply its snapshot.
// revivedBy() tells where the farmer comes back: where they lay if someone helped, else by the wagon.
export function createRescue({ health, positionOf, nameOf = () => 'ton coéquipier', wait = RESCUE_WAIT, hold = RESCUE_HOLD, reach = RESCUE_REACH }) {
  // Per fallen id: seconds before the walk back, who is helping and for how long.
  let down = {};
  const helpedBy = new Map();
  const near = (a, b) => a && b && Math.hypot(a.x - b.x, a.z - b.z) <= reach;
  const helping = (actor) => Object.keys(down).find((id) => down[id].by === actor);
  // The fallen farmer nearest to pos within reach that nobody is helping yet.
  function fallenNear(pos, actor) {
    let best = null, bestD = Infinity;
    for (const [id, d] of Object.entries(down)) {
      const p = positionOf(id);
      if (id === actor || d.by || !near(p, pos)) continue;
      const dist = Math.hypot(p.x - pos.x, p.z - pos.z);
      if (dist < bestD) { best = id; bestD = dist; }
    }
    return best;
  }

  function forget(id) {
    helpedBy.set(id, down[id]?.by ?? null);
    delete down[id];
  }

  function interact(actor, pos) {
    if (!health.alive(actor) || helping(actor)) return false;
    const id = fallenNear(pos, actor);
    if (!id) return false;
    Object.assign(down[id], { by: actor, held: 0 });
    return true;
  }

  function hint(actor, pos) {
    const id = helping(actor);
    if (id) return `Tu relèves ${nameOf(id)}… ${Math.ceil(hold - down[id].held)} s`;
    if (!health.alive(actor)) return '';
    const fallen = fallenNear(pos, actor);
    return fallen ? `E : relever ${nameOf(fallen)}` : '';
  }

  function update(dt) {
    for (const id of health.ids()) {
      // Back up without help (a new level): by the wagon.
      if (health.alive(id)) { if (down[id]) { delete down[id]; helpedBy.set(id, null); } continue; }
      down[id] ??= { wait, by: null, held: 0 };
      helpedBy.delete(id);
    }
    for (const id of Object.keys(down)) {
      if (!health.ids().includes(id)) { delete down[id]; continue; }
      const d = down[id];
      // A helper who walks off or falls in turn has to start over.
      if (d.by && (!health.alive(d.by) || !near(positionOf(d.by), positionOf(id)))) Object.assign(d, { by: null, held: 0 });
      if (d.by) d.held += dt; else d.wait -= dt;
      if (d.held >= hold || d.wait <= 0) {
        forget(id);
        health.revive(id, RESCUE_HEALTH);
      }
    }
  }

  return {
    interact, hint, update,
    releaseActor(id) {
      const helped = helping(id);
      if (helped) Object.assign(down[helped], { by: null, held: 0 });
    },
    state: (id) => down[id] ?? null,
    revivedBy: (id) => helpedBy.get(id) ?? null,
    snapshot: () => down,
    // An id gone from the host's list got back up: keep who helped, for revivedBy().
    applySnapshot(s) {
      const next = {};
      for (const [id, d] of Object.entries(s)) {
        if (d && Number.isFinite(d.wait) && Number.isFinite(d.held) && (d.by === null || typeof d.by === 'string')) next[id] = { wait: d.wait, by: d.by, held: d.held };
      }
      for (const id of Object.keys(down)) if (!next[id]) helpedBy.set(id, down[id].by);
      for (const id of Object.keys(next)) helpedBy.delete(id);
      down = next;
    },
  };
}
