import { createBuffer, lerpAngle } from './interp.js';

const lerp = (a, b, k) => a + (b - a) * k;
// A guest's hold on the wagon goes slack when its poses stop (tab hidden or closed).
const SLACK_AFTER = 0.5;

// The other players' farmers, drawn from their poses. On the host a farmer holding the wagon also
// gets a real grip on it, so their push counts.
// isHost() says whether this browser runs the wagon. makeCharacter(name, skin) → { root, update, setSkin(skin), setName(name), dispose(), character }.
// Each farmer is registered in actors (when given) so the items can hang what they hold on them;
// chopOf(id) is their axe swing progress, from the shared bridge state.
export function createRemoteFarmers({ wagon, isHost, makeCharacter, actors, chopOf }) {
  const farmers = new Map();
  const colliders = [];

  function upsert(id, { name, skin }) {
    const f = farmers.get(id);
    if (!f) {
      const collider = { x: 0, z: -1e4, r: 0.3 };
      const char = makeCharacter(name, skin);
      farmers.set(id, { char, buffer: createBuffer(), grip: null, last: null, name, skin, collider });
      colliders.push(collider);
      actors?.set(id, { character: char.character, position: char.root.position, getFacing: () => char.root.rotation.y });
      return;
    }
    if (f.skin !== skin) { f.char.setSkin(skin); f.skin = skin; }
    if (f.name !== name) { f.char.setName(name); f.name = name; }
  }

  function release(f) {
    if (f.grip) wagon.release(f.grip);
    f.grip = null;
  }

  function remove(id) {
    const f = farmers.get(id);
    if (!f) return;
    release(f);
    f.char.dispose();
    colliders.splice(colliders.indexOf(f.collider), 1);
    farmers.delete(id);
    actors?.remove(id);
  }

  // Two guests grabbing the same place at once both get it: they overlap until one lets go.
  function mirrorGrip(f, g) {
    if (f.grip && (f.grip.kind !== g?.kind || f.grip.slot !== g.slot)) release(f);
    if (!g) return;
    f.grip ??= wagon.grab(g.kind, g.slot);
    f.grip.drive = g.drive;
    f.grip.steer = g.steer;
    f.grip.sprint = g.sprint;
    f.grip.power = g.power ?? 1;
  }

  function receivePose(id, t, { type, ...pose }) {
    const f = farmers.get(id);
    if (!f) return;
    f.buffer.push(t, pose);
    f.last = pose;
    f.lastAt = t;
    if (isHost()) mirrorGrip(f, pose.grip);
  }

  function update(dt, now) {
    for (const [id, f] of farmers) {
      if (f.grip && isHost() && now - f.lastAt > SLACK_AFTER) Object.assign(f.grip, { drive: 0, steer: 0, sprint: false });
      const s = f.buffer.sample(now);
      if (!s) continue;
      const a = s.a.state, b = s.b.state, k = s.k;
      // Hands on the handle: stand where the wagon as drawn here has it.
      const at = b.grip ? wagon.gripPoint(b.grip.kind, b.grip.slot) : { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k), yaw: lerpAngle(a.facing, b.facing, k) };
      f.char.root.position.set(at.x, lerp(a.y, b.y, k), at.z);
      f.char.root.rotation.y = at.yaw;
      // Hand points only exist for the wagon handles: any other two-handed pose falls back to none.
      const pose = b.grip ? b.anim.pose : ['drink', 'crank'].includes(b.anim.pose) ? b.anim.pose : null;
      f.char.update(dt, { ...b.anim, pose, hands: b.grip ? wagon.handPoints(b.grip.kind, b.grip.slot) : null, chop: chopOf?.(id) ?? null });
      f.collider.x = at.x;
      f.collider.z = at.z;
    }
  }

  // Places on the wagon held by these farmers, as their last pose says.
  const holds = (kind, slot) => [...farmers.values()].some((f) => f.last?.grip?.kind === kind && f.last.grip.slot === slot);

  const poses = () => [...farmers].filter(([, f]) => f.last).map(([id, f]) => ({ id, ...f.last }));

  return {
    upsert, remove, receivePose, update, poses, holds, colliders,
    has: (id) => farmers.has(id),
    ids: () => [...farmers.keys()],
    gripOf: (id) => farmers.get(id)?.grip ?? null,
    // Their latest pose as received (null before the first one).
    lastPose: (id) => farmers.get(id)?.last ?? null,
    // Their latest pose while it says they haul on the rope; null once their poses stop coming.
    hauling: (id, now) => {
      const f = farmers.get(id);
      return f?.last?.haul && now - f.lastAt <= SLACK_AFTER ? f.last : null;
    },
    get count() { return farmers.size; },
  };
}
