import * as THREE from 'three';
import { groundHeight, surfaceHeight, WATER_LEVEL, keepInPlay } from '../world/geography.js';
import { nameTag } from '../ui/nametag.js';

const WALK = 3.6;
const RUN = 6.5;
const REACH = 0.7;

// Orders on the number keys.
export const BOT_ORDERS = {
  Digit1: { id: 'auto', label: 'Auto: follows you and helps at the wagon' },
  Digit2: { id: 'push', label: 'Pushes the wagon forward' },
  Digit3: { id: 'pull', label: 'Pulls the wagon by the drawbar' },
  Digit4: { id: 'wait', label: 'Waits here' },
  Digit5: { id: 'follow', label: 'Follows you, hands off the wagon' },
};

// A helper farmer: tags along behind the player, and whenever the player works the wagon (pushing,
// pulling or hauling on the rope) runs to the free handle and puts their back into it the same way.
export function createBot(scene, { start, colliders, wagon, player, rope, character }) {
  scene.add(character.root);
  const tag = nameTag('Bot');
  tag.position.y = character.height + 0.2;
  character.root.add(tag);

  const pos = new THREE.Vector3(start.x, groundHeight(start.x, start.z), start.z);
  const lastInPlay = { x: start.x, z: start.z };
  const vel = new THREE.Vector3();
  let facing = 0, grounded = true, stun = 0, lastVerticalSpeed = 0;
  let grip = null, letGo = 0, drive = 0;
  let order = 'auto';
  const waitAt = new THREE.Vector3();

  const groundAt = (x, z) => Math.max(surfaceHeight(x, z, pos.y), WATER_LEVEL - 0.6);

  function turnTo(want, dt, rate) {
    const diff = Math.atan2(Math.sin(want - facing), Math.cos(want - facing));
    facing += diff * Math.min(1, dt * rate);
  }

  // Which handle to take so we work together: the other end from the player, or the tailgate
  // (front rope) / drawbar (rear rope) while they haul.
  function wantedHandle() {
    const pg = player.grip;
    if (order === 'wait' || order === 'follow') return null;
    // Ordered to a handle: take it, unless the player already holds that one.
    if (order === 'push' || order === 'pull') return pg?.kind === order ? (order === 'push' ? 'pull' : 'push') : order;
    if (pg) return pg.kind === 'push' ? 'pull' : 'push';
    if (rope.state === 'pulley') return rope.anchorFront ? 'push' : 'pull';
    return null;
  }
  // Same direction as the player: their drive at the wagon, or the way the rope is hauling.
  function wantedDrive() {
    if (order === 'push' || order === 'pull') return 1;
    if (player.grip) return player.grip.drive;
    if (rope.hauling) return rope.anchorFront ? 1 : -1;
    return 0;
  }

  function updateGripped(dt) {
    drive = THREE.MathUtils.damp(drive, wantedDrive(), 6, dt);
    grip.drive = Math.abs(drive) < 0.05 ? 0 : drive;
    grip.steer = grip.kind === 'pull' && player.grip ? player.grip.steer : 0;
    grip.sprint = false;
    const gp = wagon.gripPoint(grip.kind, grip.slot);
    pos.x = THREE.MathUtils.damp(pos.x, gp.x, 14, dt);
    pos.z = THREE.MathUtils.damp(pos.z, gp.z, 14, dt);
    // On the bridge, up at deck level like the player (see wagon.standOn).
    const floor = wagon.standOn(pos.x, pos.z);
    pos.y = Math.max(groundAt(pos.x, pos.z), floor ?? -Infinity);
    turnTo(gp.yaw, dt, 12);
    const v = wagon.state.v;
    const tread = grip.drive !== 0 && Math.abs(v) < 0.4 ? 0.7 : 0;
    const dir = Math.abs(v) > 0.05 ? Math.sign(v) : (Math.sign(grip.drive) || 1);
    character.root.position.copy(pos);
    character.root.rotation.y = facing;
    character.update(dt, { speed: Math.max(Math.abs(v), tread), grounded: true, pose: grip.kind, effort: Math.abs(grip.drive), dir, hands: wagon.handPoints(grip.kind, grip.slot), floor });
  }

  const desired = new THREE.Vector3(), away = new THREE.Vector3(), side = new THREE.Vector3(), toTarget = new THREE.Vector3();
  function update(dt) {
    stun = Math.max(0, stun - dt);
    const wanted = wantedHandle();
    // Already holding it, or a free place on it to go to: otherwise it is as if none was wanted.
    const handle = wanted && (grip?.kind === wanted || wagon.freeSlots(wanted).length) ? wanted : null;
    const slot = handle && grip?.kind !== handle ? wagon.freeSlots(handle)[0] : grip?.slot;

    // Thrown off when the wagon goes into the river.
    if (grip && wagon.falling) { wagon.release(grip); grip = null; drive = 0; }
    // Let go a moment after the player stops working the wagon.
    if (grip) {
      letGo = handle === grip.kind ? 0 : letGo + dt;
      if (letGo > 0.5) { wagon.release(grip); grip = null; drive = 0; }
      else { updateGripped(dt); return; }
    }

    // Where to go: the free handle, or a spot just behind and to the side of the player.
    let target, stopAt;
    if (handle && stun <= 0) {
      const gp = wagon.gripPoint(handle, slot);
      target = new THREE.Vector3(gp.x, 0, gp.z);
      stopAt = 0;
      if (Math.hypot(pos.x - gp.x, pos.z - gp.z) < REACH && grounded && !wagon.falling) {
        grip = wagon.grab(handle, slot);
        letGo = 0;
        updateGripped(dt);
        return;
      }
    } else if (order === 'wait') {
      target = waitAt.clone();
      stopAt = 0.3;
    } else {
      const p = player.position;
      const f = Math.atan2(player.velocity.x, player.velocity.z) || facing;
      target = new THREE.Vector3(p.x - Math.sin(f) * 1.8 + Math.cos(f) * 1.4, 0, p.z - Math.cos(f) * 1.8 - Math.sin(f) * 1.4);
      stopAt = 1.2;
    }

    desired.set(target.x - pos.x, 0, target.z - pos.z);
    const dist = desired.length();
    const speed = dist > 8 ? RUN : WALK;
    desired.normalize().multiplyScalar(dist <= stopAt ? 0 : Math.min(speed, (dist - stopAt) * 2.5 + 0.6));
    toTarget.set(target.x - pos.x, 0, target.z - pos.z);
    // Steer round obstacles (trees, rocks, the wagon, the player): push away and slide sideways.
    const obstacles = colliders.concat(wagon.colliders(), [{ x: player.position.x, z: player.position.z, r: 0.35 }]);
    for (const o of obstacles) {
      away.set(pos.x - o.x, 0, pos.z - o.z);
      const d = away.length(), range = o.r + 1.1;
      if (d > range || d < 1e-4) continue;
      away.divideScalar(d);
      const k = (range - d) / range;
      desired.addScaledVector(away, k * 4);
      // Slide round on whichever side gets closer to the target.
      side.set(-away.z, 0, away.x);
      if (side.dot(toTarget) < 0) side.negate();
      desired.addScaledVector(side, k * 3);
    }
    if (stun > 0) desired.set(0, 0, 0);
    if (desired.length() > speed) desired.setLength(speed);

    if (!(stun > 0 && !grounded)) {
      vel.x = THREE.MathUtils.damp(vel.x, desired.x, grounded ? 12 : 4, dt);
      vel.z = THREE.MathUtils.damp(vel.z, desired.z, grounded ? 12 : 4, dt);
    }
    vel.y -= 18 * dt;
    pos.x += vel.x * dt;
    pos.z += vel.z * dt;

    // Run over by the wagon: same tumble as the player.
    const wv = wagon.velocity();
    if (stun <= 0 && wv.length() > 0.6) {
      for (const c of wagon.colliders()) {
        const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz);
        if (d < c.r + 0.45 && dx * wv.x + dz * wv.y > 0) {
          vel.set((dx / d) * 4 + wv.x, 5.5, (dz / d) * 4 + wv.y);
          grounded = false;
          stun = 1.6;
          character.tumble();
          break;
        }
      }
    }
    for (const c of obstacles) {
      const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), min = c.r + 0.35;
      if (d < min && d > 1e-4) { pos.x = c.x + (dx / d) * min; pos.z = c.z + (dz / d) * min; }
    }
    keepInPlay(pos, lastInPlay);

    const g = groundAt(pos.x, pos.z);
    pos.y += vel.y * dt;
    if (pos.y <= g) {
      if (!grounded) lastVerticalSpeed = vel.y;
      pos.y = g;
      vel.y = 0;
      grounded = true;
    } else if (pos.y > g + 0.08) grounded = false;
    else { pos.y = THREE.MathUtils.damp(pos.y, g, 20, dt); vel.y = Math.min(vel.y, 0); grounded = true; }

    const horizontal = Math.hypot(vel.x, vel.z);
    if (horizontal > 0.3) turnTo(Math.atan2(vel.x, vel.z), dt, 12);
    // Waiting at the handle side: face the wagon.
    else if (handle) turnTo(wagon.gripPoint(handle, slot).yaw, dt, 6);
    character.root.position.copy(pos);
    character.root.rotation.y = facing;
    character.update(dt, { speed: horizontal, grounded, sprint: horizontal > WALK + 0.5, verticalSpeed: grounded ? lastVerticalSpeed : vel.y });
    if (grounded) lastVerticalSpeed = 0;
  }

  function command(id) {
    order = id;
    if (id === 'wait') waitAt.copy(pos);
  }

  function release() {
    if (grip) wagon.release(grip);
    grip = null;
    drive = 0;
  }

  return { update, command, release, position: pos, get grip() { return grip; }, get order() { return order; } };
}
