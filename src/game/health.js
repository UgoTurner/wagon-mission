export const MAX_HEALTH = 100;
export const BITE = 25;
export const HONEY = 40;

// Health per player id, 0..MAX_HEALTH. The host owns it; guests just apply its snapshot.
export function createHealth() {
  const values = new Map();
  const listeners = [];
  const clamp = (v) => Math.max(0, Math.min(MAX_HEALTH, v));

  // An id nobody joined (the bot) is never hurt: it reads as full.
  const get = (id) => values.get(id) ?? MAX_HEALTH;

  return {
    join: (id) => { if (!values.has(id)) values.set(id, MAX_HEALTH); },
    leave: (id) => { values.delete(id); },
    hurt(id, n) {
      const v = values.get(id);
      if (v === undefined || v <= 0) return;
      values.set(id, clamp(v - n));
      if (values.get(id) === 0) listeners.forEach((fn) => fn(id));
    },
    heal(id, n) {
      const v = values.get(id);
      if (v === undefined || v <= 0) return;
      values.set(id, clamp(v + n));
    },
    get,
    alive: (id) => get(id) > 0,
    allDead: (ids) => ids.length > 0 && ids.every((id) => values.get(id) === 0),
    revive(id, n) { if (values.get(id) === 0) values.set(id, clamp(n)); },
    reviveAll() { for (const id of values.keys()) values.set(id, MAX_HEALTH); },
    ids: () => [...values.keys()],
    snapshot: () => Object.fromEntries(values),
    // Not a hurt: no `died` event, the host already ran it.
    applySnapshot(s) {
      values.clear();
      for (const [id, v] of Object.entries(s)) values.set(id, clamp(v));
    },
    on(event, fn) { if (event === 'died') listeners.push(fn); },
  };
}

// Lays a farmer's model on its back (or stands it back up), eased over time.
export function collapse(root, dead, dt) {
  root.rotation.order = 'YXZ';
  const k = Math.min(1, dt * 8);
  root.rotation.x += ((dead ? -Math.PI / 2 : 0) - root.rotation.x) * k;
}
