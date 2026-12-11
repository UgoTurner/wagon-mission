import * as THREE from 'three';
import { createCart } from '../world/farm.js';
import { createHeadlight } from './headlight.js';
import { lerpAngle } from '../net/interp.js';
import { UPGRADES } from '../game/catalog.js';
import { groundHeight, surfaceHeight, inPlay, roughness, WATER_LEVEL } from '../world/geography.js';

// Tuned so one farmer moves the loaded wagon slowly on the flat, stalls on real slopes and needs
// help uphill; let go on a slope and it rolls back down.
// The load grows with the team so every farmer has roughly the same work to do:
// 120 kg alone, 210 kg for two, +90 kg per extra farmer.
// Once every place on the handles is taken it grows half as fast: farmers past that can only haul on
// the rope, which then has to be used on the slopes (435 kg for five, 660 kg for ten).
const BASE_MASS = 120;
const MASS_PER_EXTRA_FARMER = 90;
const MASS_PER_FARMER_OFF_HANDLES = 45;
// Two side by side at the tailgate, two on the drawbar's crossbar.
const SLOTS_PER_HANDLE = 2;
export const wagonMass = (farmers) => {
  const onHandles = Math.max(1, Math.min(farmers, 2 * SLOTS_PER_HANDLE));
  return BASE_MASS + MASS_PER_EXTRA_FARMER * (onHandles - 1) + MASS_PER_FARMER_OFF_HANDLES * Math.max(0, farmers - onHandles);
};
const GRAVITY = 9.8;
const ROLLING = 0.025;
const STATIC = 0.032;
const PUSH_FORCE = 300;
const PUSH_SPEED = 1.5;
const MAX_STEER = 0.55;
// Crossbar height while pulled: lower and the farmer's arms are stretched straight to reach it behind them.
const BAR_HAND_HEIGHT = 0.58;
const BODY_RADIUS = 0.8;

// Wooden wheels jam on stony ground; tyres keep them rolling there and halve the drag.
export const wheelJams = (tyred, rough) => !tyred && rough > 0.3;
// Tyres go on the wheels in wheelSpots order: wheel i has one once more than i are fitted.
// Into current, the host's levels this game knows; anything else is left as it was.
export function readUpgrades(current, incoming) {
  for (const [id, { max }] of Object.entries(UPGRADES)) {
    const n = incoming?.[id];
    if (Number.isInteger(n) && n >= 0 && n <= max) current[id] = n;
  }
}
export const tyredWheels = (count) => [0, 1, 2, 3].map((i) => i < count);
// A move jams when the wheel would be on stones and its roughness does not strictly drop (so backing out works).
export const moveJams = (tyred, now, next) => wheelJams(tyred, next) && !(next < now);
export const stoneDrag = (tyred, rough) => 1 + (tyred ? 0.75 : 1.5) * rough;

const KNOCK_SPEED = 0.6;
const KNOCK_REACH = BODY_RADIUS + 0.45;
// Only a farmer in its path is run over: one beside it (wedging a wheel, say) is just nudged aside.
const KNOCK_HALF_WIDTH = 0.7;
// Offset of the farmer from a body circle, and the wagon's ground velocity.
export const runsOver = (dx, dz, vx, vz) => {
  const speed = Math.hypot(vx, vz);
  return speed > KNOCK_SPEED && Math.hypot(dx, dz) < KNOCK_REACH && dx * vx + dz * vz > 0
    && Math.abs(dx * vz - dz * vx) < KNOCK_HALF_WIDTH * speed;
};

export function createWagon(scene, start, obstacles) {
  const w = createCart();
  const root = new THREE.Group();
  root.add(w.cart);
  const headlight = createHeadlight();
  w.cart.add(headlight.root);
  scene.add(root);

  const wheelbase = w.frontAxleZ - w.rearAxleZ;
  const halfLength = w.length / 2;
  const state = { yaw: start.yaw, v: 0, steer: 0, mass: wagonMass(1), upgrades: Object.fromEntries(Object.keys(UPGRADES).map((id) => [id, 0])) };
  let jammed = false;
  // Reference point is the cart origin (between the axles), on the ground.
  const pos = new THREE.Vector2(start.x, start.z);
  const grips = [];
  // Set each frame by the rope: a pull force (world x/z, newtons) at a front or rear anchor, and a
  // length limit that holds the wagon back once the rope is pinned at a tree.
  const rope = { force: null, front: true, limit: null, moved: false };
  let barPitch = w.barRest, barVel = 0;

  const fwd = () => new THREE.Vector2(Math.sin(state.yaw), Math.cos(state.yaw));
  const toWorld = (lx, lz, p = pos, yaw = state.yaw) =>
    new THREE.Vector2(p.x + lx * Math.cos(yaw) + lz * Math.sin(yaw), p.y - lx * Math.sin(yaw) + lz * Math.cos(yaw));
  const ground = (v2) => surfaceHeight(v2.x, v2.y, root.position.y + 0.4);
  // Set by a bridge: inZone(x, z) is the stretch of river it spans, onDeck(x, z) whether a plank or
  // the deck is under that point. Over the water there, a wheel with nothing under it tips the wagon in.
  let bridge = null;
  let fall = null;
  // Put down by a teleport, the wagon stays where it is until a farmer or the rope takes it: after a
  // fall it lands on the sloping bank, where it would roll straight back onto the bridge.
  let parked = false;
  // The body rocks on the bumps of the way, harder on stones and at speed, and nods as the wagon starts
  // or stops. Looks only: each client shakes its own.
  const sway = { roll: 0, rollV: 0, pitch: 0, pitchV: 0, heave: 0, heaveV: 0, next: 0, lastV: 0, jolt: 0 };
  // A damped spring back to rest.
  function settle(k, kV, dt) {
    sway[kV] += (-sway[k] * 110 - sway[kV] * 9) * dt;
    sway[k] = THREE.MathUtils.clamp(sway[k] + sway[kV] * dt, -0.07, 0.07);
  }
  function updateSway(dt) {
    const speed = Math.abs(state.v);
    if (speed > 0.15 && (sway.next -= speed * dt) <= 0) {
      const rough = wheelSpots.reduce((sum, _, i) => { const q = wheelAt(i); return sum + roughness(q.x, q.y); }, 0) / 4;
      sway.next = (0.35 + Math.random() * 0.9) / (1 + rough * 2);
      const hit = Math.min(1, (0.25 + rough * 1.2) * (0.4 + speed * 0.5));
      sway.rollV += (Math.random() - 0.5) * 1.1 * hit;
      sway.pitchV += (Math.random() - 0.5) * 0.5 * hit;
      sway.heaveV += 0.4 * hit;
      sway.jolt = Math.max(sway.jolt, hit);
    }
    sway.pitchV -= THREE.MathUtils.clamp(state.v - sway.lastV, -0.5, 0.5) * 2;
    sway.lastV = state.v;
    settle('roll', 'rollV', dt);
    settle('pitch', 'pitchV', dt);
    settle('heave', 'heaveV', dt);
    sway.jolt = Math.max(0, sway.jolt - dt * 3);
  }
  const overWater = (q) => groundHeight(q.x, q.y) < WATER_LEVEL - 0.15;

  // Three circles along the bed stand in for the wagon in collisions.
  const circles = (p = pos, yaw = state.yaw) => [-0.85, 0, 0.85].map((lz) => toWorld(0, lz, p, yaw));
  // Wheel contact points on the ground: rear left, rear right, front left, front right.
  const wheelSpots = [[-1, w.rearAxleZ, w.rRear], [1, w.rearAxleZ, w.rRear], [-1, w.frontAxleZ, w.rFront], [1, w.frontAxleZ, w.rFront]];
  const wheelAt = (i, p = pos, yaw = state.yaw) => toWorld(wheelSpots[i][0] * w.track, wheelSpots[i][1], p, yaw);
  // Chocks wedged behind a wheel (world x/z, wheel index): the wheel cannot roll back onto them.
  const chocks = [];
  const chocked = (p, yaw) => chocks.some((c) => {
    const f = new THREE.Vector2(Math.sin(yaw), Math.cos(yaw));
    const ahead = (q) => (q.x - c.x) * f.x + (q.y - c.z) * f.y;
    const side = (q) => Math.abs((q.x - c.x) * f.y - (q.y - c.z) * f.x);
    const next = wheelAt(c.wheel, p, yaw), now = wheelAt(c.wheel);
    // Only when that wheel is lined up with the chock and rolling back onto it.
    return side(next) < 0.3 && ahead(next) > -0.3 && ahead(next) < wheelSpots[c.wheel][2] * 0.55 && ahead(next) < ahead(now);
  });

  // Wheel meshes in wheelSpots order (the cart lists them front first, left then right).
  const wheelMesh = wheelSpots.map(([side, z]) => w.wheels.find((wh) => wh.sign === side && wh.front === (z === w.frontAxleZ)));
  const jams = (p, yaw) => {
    const tyres = tyredWheels(state.upgrades.tyre);
    return wheelSpots.some((_, i) => {
      const next = wheelAt(i, p, yaw), now = wheelAt(i);
      return moveJams(tyres[i], roughness(now.x, now.y), roughness(next.x, next.y));
    });
  };

  const blocked = (p, yaw) => {
    for (const c of circles(p, yaw)) {
      if (!inPlay(c.x, c.y)) return true;
      // The river bed is too deep for the wheels: the wagon stops at the water's edge (but rolls out
      // onto a bridge, where the wheels decide).
      if (overWater(c) && !bridge?.inZone(c.x, c.y)) return true;
      for (const o of obstacles) if (Math.hypot(c.x - o.x, c.y - o.z) < BODY_RADIUS + o.r) return true;
    }
    if (rope.limit) {
      const a = toWorld(0, rope.front ? halfLength : -halfLength, p, yaw);
      const now = toWorld(0, rope.front ? halfLength : -halfLength);
      const d = Math.hypot(a.x - rope.limit.x, a.y - rope.limit.z);
      // Only block moves that stretch the rope further.
      if (d > rope.limit.max && d > Math.hypot(now.x - rope.limit.x, now.y - rope.limit.z)) return true;
    }
    return false;
  };

  function place() {
    const g = (lx, lz) => ground(toWorld(lx, lz));
    const t = w.track;
    const front = (g(-t, w.frontAxleZ) + g(t, w.frontAxleZ)) / 2;
    const rear = (g(-t, w.rearAxleZ) + g(t, w.rearAxleZ)) / 2;
    const left = (g(-t, w.frontAxleZ) + g(-t, w.rearAxleZ)) / 2;
    const right = (g(t, w.frontAxleZ) + g(t, w.rearAxleZ)) / 2;
    root.position.set(pos.x, (front + rear) / 2 - 0.02, pos.y);
    root.rotation.y = state.yaw;
    w.cart.rotation.set(-Math.atan2(front - rear, wheelbase) + sway.pitch, 0, Math.atan2(right - left, t * 2) + sway.roll);
    w.cart.position.y = Math.max(0, sway.heave) * 0.6;
    w.frontAxle.rotation.y = state.steer;
    const tyres = tyredWheels(state.upgrades.tyre);
    wheelMesh.forEach((wh, i) => { wh.band.visible = tyres[i]; });
    headlight.set(state.upgrades.headlight > 0);
    w.drawbar.rotation.x = barPitch;
    root.updateMatrixWorld(true);
    return { front, rear };
  }

  // Tipping over the side into the river: drops into the water and rolls onto that side.
  function startFall(wheel, p, yaw) {
    pos.copy(p);
    state.yaw = yaw;
    fall = { t: 0, side: wheelSpots[wheel][0], y: root.position.y, vy: 0, roll: w.cart.rotation.z, pitch: w.cart.rotation.x };
    state.v = 0;
    grips.length = 0;
  }
  function updateFall(dt) {
    fall.t += dt;
    const k = THREE.MathUtils.smoothstep(fall.t, 0, 1.1);
    fall.vy -= 9.8 * dt;
    fall.y = Math.max(WATER_LEVEL - 0.95, fall.y + fall.vy * dt * Math.min(1, fall.t * 2.5));
    const side = toWorld(fall.side, 0).sub(pos);
    root.position.set(pos.x + side.x * 0.9 * k, fall.y, pos.y + side.y * 0.9 * k);
    w.cart.rotation.z = THREE.MathUtils.lerp(fall.roll, -fall.side * 1.25, k);
    w.cart.rotation.x = THREE.MathUtils.lerp(fall.pitch, 0.12, k);
  }

  // On a guest the host's snapshots drive the wagon: no physics here, just the wheels and the fall.
  let remote = false;
  function update(dt) {
    if (fall) { updateFall(dt); return; }
    if (remote) {
      for (const wh of w.wheels) wh.spin.rotation.z += (wh.sign * state.v * dt) / wh.r;
      updateSway(dt);
      place();
      return;
    }
    const { front, rear } = place();
    jammed = false;

    // Forces along the wagon's heading: farmers, gravity on the slope, rolling resistance.
    let force = 0, pushSteer = 0, pullSteer = 0, pulling = false;
    for (const g of grips) {
      const vmax = PUSH_SPEED * (g.sprint ? 1.35 : 1);
      const along = g.drive * state.v;
      g.effort = Math.abs(g.drive);
      force += g.drive * PUSH_FORCE * (g.power ?? 1) * (g.sprint ? 1.25 : 1) * Math.max(0, 1 - along / vmax);
      if (g.kind === 'pull') { pulling = true; pullSteer += g.steer; } else pushSteer += g.steer;
    }
    // Whoever holds the drawbar steers; two pulling opposite ways cancel out.
    let steerInput = THREE.MathUtils.clamp(pulling ? pullSteer : pushSteer, -1, 1);
    if (rope.force) {
      const f = fwd();
      force += rope.force.x * f.x + rope.force.z * f.y;
      // A rope on the front swings the front axle towards where it pulls, like the drawbar.
      if (rope.front && !grips.length) {
        const rel = Math.atan2(rope.force.x, rope.force.z) - state.yaw;
        steerInput = THREE.MathUtils.clamp(Math.atan2(Math.sin(rel), Math.cos(rel)) / MAX_STEER, -1, 1);
      }
    }
    const slope = (front - rear) / wheelbase;
    force -= state.mass * GRAVITY * slope;
    const normal = state.mass * GRAVITY;
    // Stony ground drags on the wheels: averaged over the four, each by its own ground and tyre.
    const tyres = tyredWheels(state.upgrades.tyre);
    const drag = wheelSpots.reduce((sum, _, i) => { const q = wheelAt(i); return sum + stoneDrag(tyres[i], roughness(q.x, q.y)); }, 0) / 4;
    if (Math.abs(state.v) < 0.03 && Math.abs(force) < STATIC * drag * normal) state.v = 0;
    else {
      const dir = Math.abs(state.v) < 0.03 ? Math.sign(force) : Math.sign(state.v);
      state.v += ((force - dir * ROLLING * drag * normal) / state.mass) * dt;
      // Rolling resistance can stop the wagon but not push it backwards.
      if (dir !== 0 && Math.sign(state.v) === -dir && Math.abs(force) < ROLLING * drag * normal) state.v = 0;
    }
    if (grips.length || rope.force) parked = false;
    state.v = parked ? 0 : THREE.MathUtils.clamp(state.v, -4, 4);

    // Front axle turns towards the steering input and settles straight when nobody steers.
    const steerTarget = steerInput * MAX_STEER;
    state.steer += THREE.MathUtils.clamp(steerTarget - state.steer, -1.2 * dt, 1.2 * dt);

    // Bicycle model around the rear axle.
    const yaw = state.yaw + (state.v * Math.tan(state.steer) / wheelbase) * dt;
    const p = pos.clone().add(fwd().multiplyScalar(state.v * dt));
    // Keep the rear axle on the turning path rather than the centre.
    p.add(new THREE.Vector2(Math.sin(yaw) - Math.sin(state.yaw), Math.cos(yaw) - Math.cos(state.yaw)).multiplyScalar(-w.rearAxleZ));
    if (chocked(p, yaw)) {
      // Wedged: the wheel sits against the chock and the wagon stays put.
      state.v = 0;
    } else if (blocked(p, yaw)) {
      // Thud against the obstacle: a small bounce back.
      if (Math.abs(state.v) > 0.3) sway.jolt = 1;
      state.v *= -0.15;
    } else if (jams(p, yaw)) {
      state.v = 0;
      jammed = true;
    } else {
      // Rolling over the bridge: a wheel off the planks goes over the edge.
      const off = bridge ? [0, 1, 2, 3].find((i) => {
        const q = wheelAt(i, p, yaw);
        return bridge.inZone(q.x, q.y) && overWater(q) && !bridge.onDeck(q.x, q.y);
      }) : undefined;
      if (off !== undefined) { startFall(off, p, yaw); return; }
      pos.copy(p);
      state.yaw = yaw;
    }

    for (const wh of w.wheels) wh.spin.rotation.z += (wh.sign * state.v * dt) / wh.r;

    // The drawbar is lifted to hand height while someone pulls, and drops with a bounce when let go.
    const target = pulling ? Math.asin((w.rFront - BAR_HAND_HEIGHT) / w.barLen) : w.barRest;
    barVel += ((target - barPitch) * 90 - barVel * 9) * dt;
    barPitch += barVel * dt;
    if (!pulling && barPitch > w.barRest) { barPitch = w.barRest; barVel *= -0.35; }
    updateSway(dt);
    place();
  }

  // Sideways offset of each place on a handle, from the wagon's centre line.
  const slotX = (kind, slot) => (slot ? 1 : -1) * (kind === 'push' ? 0.36 : 0.27);

  // Where a farmer stands to grab each place on a handle, and which way they face.
  const tip = new THREE.Vector3();
  function gripPoint(kind, slot = 0) {
    if (kind === 'push') {
      // Far enough back that the leaning farmer (and the hat brim) stays clear of the tailgate.
      const p = toWorld(slotX(kind, slot), -halfLength - 0.68);
      return { x: p.x, z: p.y, yaw: state.yaw };
    }
    tip.set(slotX(kind, slot), 0, w.barLen + 0.1);
    w.drawbar.localToWorld(tip);
    const barYaw = state.yaw + state.steer;
    return { x: tip.x, z: tip.z, yaw: barYaw };
  }

  // Where the palms go: on the tailgate's lower board, or around the drawbar's crossbar.
  function handPoints(kind, slot = 0) {
    const x = slotX(kind, slot);
    const pts = [-1, 1].map((s) => new THREE.Vector3());
    if (kind === 'push') pts.forEach((p, i) => w.cart.localToWorld(p.set(x + (i ? 1 : -1) * 0.22, w.bedY + 0.12, -halfLength - 0.04)));
    else pts.forEach((p, i) => w.drawbar.localToWorld(p.set(x + (i ? 1 : -1) * 0.15, 0.02, w.barLen + 0.04)));
    return pts;
  }

  // On a guest the other farmers' grips live in their poses, not here: takenElsewhere(kind, slot)
  // says whether one of them holds that place.
  let takenElsewhere = () => false;
  const freeSlots = (kind) => Array.from({ length: SLOTS_PER_HANDLE }, (_, s) => s)
    .filter((s) => !grips.some((g) => g.kind === kind && g.slot === s) && !takenElsewhere(kind, s));

  // A guest's grip mirrored on the host passes the place it chose; otherwise the first free one.
  // Null when the handle is full.
  function grab(kind, slot = freeSlots(kind)[0]) {
    if (slot === undefined) return null;
    const g = { kind, slot, drive: 0, steer: 0, sprint: false, effort: 0 };
    // Nothing to hold while it tips into the river: a grip added now would outlive the fall.
    if (!fall) grips.push(g);
    return g;
  }
  const release = (g) => { const i = grips.indexOf(g); if (i >= 0) grips.splice(i, 1); };

  // Velocity of the wagon on the ground, for knocking farmers over.
  const velocity = () => fwd().multiplyScalar(state.v);
  const colliders = () => circles().map((c) => ({ x: c.x, z: c.y, r: BODY_RADIUS }));
  // Launch velocity for a farmer at (x, z) run over by the wagon, or null.
  function knock(x, z) {
    const wv = velocity();
    for (const c of circles()) {
      const dx = x - c.x, dz = z - c.y;
      if (!runsOver(dx, dz, wv.x, wv.y)) continue;
      const d = Math.hypot(dx, dz) || 1;
      return { x: (dx / d) * 4 + wv.x, y: 5.5, z: (dz / d) * 4 + wv.y };
    }
    return null;
  }

  // Rope tie points on the front board and the tailgate.
  const anchor = (front, out = new THREE.Vector3()) =>
    w.cart.localToWorld(out.set(0, w.bedY + 0.1, front ? halfLength + 0.03 : -halfLength - 0.03));

  // Respawn helper (also handy from the console).
  function teleport(x, z, yaw = state.yaw) {
    pos.set(x, z);
    state.yaw = yaw;
    state.v = 0;
    state.steer = 0;
    barPitch = w.barRest;
    barVel = 0;
    fall = null;
    parked = true;
    Object.assign(sway, { roll: 0, rollV: 0, pitch: 0, pitchV: 0, heave: 0, heaveV: 0, lastV: 0, jolt: 0 });
    // A rope wound round a tree back where the wagon was must let go (see rope.beginFrame).
    rope.limit = null;
    rope.moved = true;
    root.position.y = groundHeight(x, z);
    place();
  }

  place();
  const setFarmers = (n) => { state.mass = wagonMass(n); };

  const snapshot = () => ({ x: pos.x, z: pos.y, yaw: state.yaw, v: state.v, steer: state.steer, bar: barPitch, mass: state.mass, upgrades: { ...state.upgrades }, jam: jammed, fall: fall ? { t: fall.t, side: fall.side } : null });
  function applySnapshot(a, b, k) {
    // Optional: an older host sends none.
    jammed = b.jam === true;
    readUpgrades(state.upgrades, b.upgrades);
    if (b.fall) {
      // The tip-over itself is animated here from where the host says it started.
      if (!fall) {
        pos.set(b.x, b.z);
        state.yaw = b.yaw;
        place();
        fall = { t: b.fall.t, side: b.fall.side, y: root.position.y, vy: 0, roll: w.cart.rotation.z, pitch: w.cart.rotation.x };
      }
      return;
    }
    if (fall) { fall = null; root.position.y = groundHeight(b.x, b.z); }
    // A level restart teleports the wagon: jump, do not slide across the map.
    if (Math.hypot(b.x - a.x, b.z - a.z) > 5) a = b;
    pos.set(THREE.MathUtils.lerp(a.x, b.x, k), THREE.MathUtils.lerp(a.z, b.z, k));
    state.yaw = lerpAngle(a.yaw, b.yaw, k);
    state.steer = THREE.MathUtils.lerp(a.steer, b.steer, k);
    state.v = THREE.MathUtils.lerp(a.v, b.v, k);
    state.mass = b.mass;
    barPitch = THREE.MathUtils.lerp(a.bar, b.bar, k);
  }

  // Where a chock goes for wheel i: on the ground just behind the tyre.
  function chockSpot(i) {
    const c = wheelAt(i), f = fwd(), back = wheelSpots[i][2] * 0.55 + 0.08;
    return { x: c.x - f.x * back, z: c.y - f.y * back, yaw: state.yaw };
  }
  const wheelPositions = () => wheelSpots.map((_, i) => { const p = wheelAt(i); return { x: p.x, z: p.y }; });

  // Farmers holding the wagon on the bridge stay up at deck level, even where they stand between the
  // two lanes of planks (over the water): they keep their footing on the wagon they hold.
  const standOn = (x, z) => (bridge?.inZone(x, z) ? bridge.deckY : null);

  return { root, headlight, update, setFarmers, snapshot, applySnapshot, setRemote: (on) => { remote = on; }, standOn, setBridge: (b) => { bridge = b; }, get falling() { return fall !== null; }, get fallTime() { return fall ? fall.t : 0; }, chocks, chockSpot, wheelPositions, gripPoint, handPoints, freeSlots, grab, release, setTakenElsewhere: (fn) => { takenElsewhere = fn; }, colliders, knock, velocity, state, upgrade: (id) => { if (Object.hasOwn(UPGRADES, id)) state.upgrades[id] = Math.min(UPGRADES[id].max, state.upgrades[id] + 1); }, get jammed() { return jammed; },
    // 0..1: how hard the last bump or thud was, fading in a third of a second (for the camera).
    get jolt() { return sway.jolt; }, teleport, anchor, rope, ropeSpeedLimit: PUSH_SPEED };
}
