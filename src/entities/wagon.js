import * as THREE from 'three';
import { createCart } from '../world/farm.js';
import { groundHeight, surfaceHeight, PLAY_RADIUS, WATER_LEVEL } from '../world/geography.js';

// Tuned so one farmer moves the loaded wagon slowly on the flat, stalls on real slopes and needs
// help uphill; let go on a slope and it rolls back down.
// The load grows with the team so every farmer has roughly the same work to do:
// 120 kg alone, 210 kg for two, +90 kg per extra farmer.
const BASE_MASS = 120;
const MASS_PER_EXTRA_FARMER = 90;
export const wagonMass = (farmers) => BASE_MASS + MASS_PER_EXTRA_FARMER * Math.max(0, farmers - 1);
const GRAVITY = 9.8;
const ROLLING = 0.025;
const STATIC = 0.032;
const PUSH_FORCE = 300;
const PUSH_SPEED = 1.5;
const MAX_STEER = 0.55;
const BODY_RADIUS = 0.8;

export function createWagon(scene, start, obstacles) {
  const w = createCart();
  const root = new THREE.Group();
  root.add(w.cart);
  scene.add(root);

  const wheelbase = w.frontAxleZ - w.rearAxleZ;
  const halfLength = w.length / 2;
  const state = { yaw: start.yaw, v: 0, steer: 0, mass: wagonMass(1) };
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

  const blocked = (p, yaw) => {
    for (const c of circles(p, yaw)) {
      if (Math.hypot(c.x, c.y) > PLAY_RADIUS - 1) return true;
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
    w.cart.rotation.set(-Math.atan2(front - rear, wheelbase), 0, Math.atan2(right - left, t * 2));
    w.frontAxle.rotation.y = state.steer;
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

  function update(dt) {
    if (fall) { updateFall(dt); return; }
    const { front, rear } = place();

    // Forces along the wagon's heading: farmers, gravity on the slope, rolling resistance.
    let force = 0, steerInput = 0, pulling = false;
    for (const g of grips) {
      const vmax = PUSH_SPEED * (g.sprint ? 1.35 : 1);
      const along = g.drive * state.v;
      g.effort = Math.abs(g.drive);
      force += g.drive * PUSH_FORCE * (g.power ?? 1) * (g.sprint ? 1.25 : 1) * Math.max(0, 1 - along / vmax);
      if (g.kind === 'pull') { pulling = true; steerInput = g.steer; } else if (!pulling) steerInput = g.steer;
    }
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
    if (Math.abs(state.v) < 0.03 && Math.abs(force) < STATIC * normal) state.v = 0;
    else {
      const dir = Math.abs(state.v) < 0.03 ? Math.sign(force) : Math.sign(state.v);
      state.v += ((force - dir * ROLLING * normal) / state.mass) * dt;
      // Rolling resistance can stop the wagon but not push it backwards.
      if (dir !== 0 && Math.sign(state.v) === -dir && Math.abs(force) < ROLLING * normal) state.v = 0;
    }
    state.v = THREE.MathUtils.clamp(state.v, -4, 4);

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
      state.v *= -0.15;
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
    const target = pulling ? Math.asin((w.rFront - 0.5) / w.barLen) : w.barRest;
    barVel += ((target - barPitch) * 90 - barVel * 9) * dt;
    barPitch += barVel * dt;
    if (!pulling && barPitch > w.barRest) { barPitch = w.barRest; barVel *= -0.35; }
    place();
  }

  // Where a farmer stands to grab each handle, and which way they face.
  const tip = new THREE.Vector3();
  function gripPoint(kind) {
    if (kind === 'push') {
      // Far enough back that the leaning farmer (and the hat brim) stays clear of the tailgate.
      const p = toWorld(0, -halfLength - 0.68);
      return { x: p.x, z: p.y, yaw: state.yaw };
    }
    tip.set(0, 0, w.barLen + 0.12);
    w.drawbar.localToWorld(tip);
    const barYaw = state.yaw + state.steer;
    return { x: tip.x, z: tip.z, yaw: barYaw };
  }

  // Where the palms go: on the tailgate's lower board, or around the drawbar's crossbar.
  function handPoints(kind) {
    const pts = [-1, 1].map((s) => new THREE.Vector3());
    if (kind === 'push') pts.forEach((p, i) => w.cart.localToWorld(p.set((i ? 1 : -1) * 0.22, w.bedY + 0.12, -halfLength - 0.04)));
    else pts.forEach((p, i) => w.drawbar.localToWorld(p.set((i ? 1 : -1) * 0.17, 0.02, w.barLen + 0.04)));
    return pts;
  }

  function grab(kind) {
    const g = { kind, drive: 0, steer: 0, sprint: false, effort: 0 };
    // Nothing to hold while it tips into the river: a grip added now would outlive the fall.
    if (!fall) grips.push(g);
    return g;
  }
  const release = (g) => { const i = grips.indexOf(g); if (i >= 0) grips.splice(i, 1); };

  // Velocity of the wagon on the ground, for knocking farmers over.
  const velocity = () => fwd().multiplyScalar(state.v);
  const colliders = () => circles().map((c) => ({ x: c.x, z: c.y, r: BODY_RADIUS }));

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
    // A rope wound round a tree back where the wagon was must let go (see rope.beginFrame).
    rope.limit = null;
    rope.moved = true;
    root.position.y = groundHeight(x, z);
    place();
  }

  place();
  const setFarmers = (n) => { state.mass = wagonMass(n); };

  // Where a chock goes for wheel i: on the ground just behind the tyre.
  function chockSpot(i) {
    const c = wheelAt(i), f = fwd(), back = wheelSpots[i][2] * 0.55 + 0.08;
    return { x: c.x - f.x * back, z: c.y - f.y * back, yaw: state.yaw };
  }
  const wheelPositions = () => wheelSpots.map((_, i) => { const p = wheelAt(i); return { x: p.x, z: p.y }; });

  // Farmers holding the wagon on the bridge stay up at deck level, even where they stand between the
  // two lanes of planks (over the water): they keep their footing on the wagon they hold.
  const standOn = (x, z) => (bridge?.inZone(x, z) ? bridge.deckY : null);

  return { root, update, setFarmers, standOn, setBridge: (b) => { bridge = b; }, get falling() { return fall !== null; }, get fallTime() { return fall ? fall.t : 0; }, chocks, chockSpot, wheelPositions, gripPoint, handPoints, grab, release, colliders, velocity, state, teleport, anchor, rope, ropeSpeedLimit: PUSH_SPEED };
}
