import * as THREE from 'three';
import { surfaceHeight, WATER_LEVEL, PLAY_RADIUS } from '../world/geography.js';

const EYE = 1.05;
const SENSITIVITY = 0.0021;
// Third-person camera distance: mouse wheel zooms a little in or out around the default.
const TPS_DISTANCE = 3.2;
const ZOOM_MIN = 2.2, ZOOM_MAX = 9;
const TPS_TARGET = 1.0;

// Moves the little farmer; the camera either follows behind (third person, default)
// or sits at eye level (first person). V toggles between the two. E grabs or lets go of the wagon.
export function createPlayer(camera, domElement, colliders, getDynamicColliders, character, wagon, rope, chock, milk, fire, bridge) {
  const controls = new THREE.EventDispatcher();
  controls.isLocked = false;
  controls.lock = () => domElement.requestPointerLock();

  const keys = new Set();
  const vel = new THREE.Vector3();
  const feetPos = new THREE.Vector3();
  let grounded = true;
  let bobT = 0, bob = 0;
  let yaw = 0, pitch = -0.25, targetYaw = 0, targetPitch = -0.25, roll = 0;
  let facing = 0;
  let firstPerson = false;
  let lastVerticalSpeed = 0;
  let grip = null, stun = 0;
  let zoom = TPS_DISTANCE, targetZoom = TPS_DISTANCE;
  const baseFov = camera.fov;
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');

  document.addEventListener('pointerlockchange', () => {
    controls.isLocked = document.pointerLockElement === domElement;
    // update() stops driving the grip while unlocked, so whatever it last held would keep the wagon going.
    if (!controls.isLocked) {
      keys.clear();
      if (grip) { grip.drive = 0; grip.steer = 0; grip.sprint = false; }
    }
    controls.dispatchEvent({ type: controls.isLocked ? 'lock' : 'unlock' });
  });
  domElement.addEventListener('wheel', (e) => {
    if (!controls.isLocked) return;
    targetZoom = THREE.MathUtils.clamp(targetZoom + e.deltaY * 0.0025, ZOOM_MIN, ZOOM_MAX);
  }, { passive: true });
  document.addEventListener('mousemove', (e) => {
    if (!controls.isLocked) return;
    targetYaw -= e.movementX * SENSITIVITY;
    const [lo, hi] = firstPerson ? [-1.45, 1.45] : [-1.1, 0.45];
    targetPitch = THREE.MathUtils.clamp(targetPitch - e.movementY * SENSITIVITY, lo, hi);
  });

  // e.code is layout independent, so ZQSD on AZERTY maps to the same codes as WASD.
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    // F grabs or lets go of the wagon.
    if (e.code === 'KeyF' && !e.repeat && controls.isLocked) toggleGrip();
    // E interacts with items: the axe and planks first, pick up the milk, wedge a carried chock under a
    // wheel, then the rope gets its turn, then the chock is picked up; with nothing else to do, drink the
    // milk or drop the chock, then the axe or plank. Hands full of axe or plank: no torch, rope or drink.
    // Not on key repeat: holding E would swap torches (or pick up and drop) back and forth.
    if (e.code === 'KeyE' && !e.repeat && controls.isLocked && !grip) {
      const free = !bridge?.busy;
      bridge?.interact(feetPos, facing) || (free && fire?.interact(feetPos)) || milk?.pickUp(feetPos) || (chock?.carried && chock.interact(feetPos))
        || (free && rope?.interact(feetPos)) || chock?.interact(feetPos) || (free && fire?.takeBack(feetPos)) || (free && milk?.drink())
        || chock?.drop(feetPos) || bridge?.drop(feetPos, facing) || fire?.plant(feetPos, facing);
    }
    if (e.code === 'KeyV' && !e.repeat && controls.isLocked) {
      firstPerson = !firstPerson;
      character.root.visible = !firstPerson;
      targetPitch = THREE.MathUtils.clamp(targetPitch, ...(firstPerson ? [-1.45, 1.45] : [-1.1, 0.45]));
    }
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  const look = new THREE.Vector3(), target = new THREE.Vector3();
  const haul = { x: 0, y: 0 };

  // Grab the closest handle in reach: the tailgate to push, the drawbar tip to pull.
  function toggleGrip() {
    if (grip) { wagon.release(grip); grip = null; return; }
    // Hands must be free: no rope in them, no torch, no axe or plank.
    if (!wagon || wagon.falling || !grounded || stun > 0 || rope?.holding || fire?.holding || bridge?.busy) return;
    let best = null, bestD = 1.4;
    for (const kind of ['push', 'pull']) {
      const p = wagon.gripPoint(kind);
      const d = Math.hypot(p.x - feetPos.x, p.z - feetPos.z);
      if (d < bestD) { best = kind; bestD = d; }
    }
    if (!best) return;
    grip = wagon.grab(best);
    // Swing the camera round behind the farmer so the wagon is in view, not in the way.
    const behind = wagon.gripPoint(best).yaw + Math.PI;
    targetYaw += Math.atan2(Math.sin(behind - targetYaw), Math.cos(behind - targetYaw));
  }

  function updateGripped(dt) {
    // Thrown clear when the wagon goes into the river.
    if (wagon.falling) { wagon.release(grip); grip = null; return; }
    const drive = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const steer = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
    grip.drive = drive;
    grip.steer = steer;
    grip.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    grip.power = milk?.power ?? 1;

    // Hands stay on the handle: the farmer is carried along with the wagon, unless that would
    // shove them into a rock or a tree, in which case they lose their grip.
    const gp = wagon.gripPoint(grip.kind);
    if (colliders.some((c) => Math.hypot(gp.x - c.x, gp.z - c.z) < c.r + 0.3)) {
      wagon.release(grip);
      grip = null;
      return;
    }
    feetPos.x = THREE.MathUtils.damp(feetPos.x, gp.x, 14, dt);
    feetPos.z = THREE.MathUtils.damp(feetPos.z, gp.z, 14, dt);
    const floor = wagon.standOn(feetPos.x, feetPos.z);
    feetPos.y = Math.max(groundAt(feetPos.x, feetPos.z), floor ?? -Infinity);
    let diff = gp.yaw - facing;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    facing += diff * Math.min(1, dt * 12);
    const wv = wagon.velocity();
    vel.set(wv.x, 0, wv.y);

    // Feet keep treading while straining against a wagon that barely moves; dragged backwards when it rolls back.
    const v = wagon.state.v;
    const tread = drive !== 0 && Math.abs(v) < 0.4 ? 0.7 : 0;
    const dir = Math.abs(v) > 0.05 ? Math.sign(v) : (drive || 1);
    character.root.position.copy(feetPos);
    character.root.rotation.y = facing;
    character.update(dt, { speed: Math.max(Math.abs(v), tread), grounded: true, pose: grip.kind, effort: Math.abs(drive), dir, hands: wagon.handPoints(grip.kind), floor });
  }

  function groundAt(x, z) {
    return Math.max(surfaceHeight(x, z, feetPos.y), WATER_LEVEL - 0.6);
  }

  function placeCamera(dt) {
    if (firstPerson) {
      camera.position.set(feetPos.x, feetPos.y + EYE + Math.sin(bobT) * 0.025 * bob, feetPos.z);
      camera.quaternion.setFromEuler(euler.set(pitch, yaw, roll, 'YXZ'));
      return;
    }
    // Orbit behind the character; never dip under the terrain.
    look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    target.set(feetPos.x, feetPos.y + TPS_TARGET, feetPos.z);
    zoom = THREE.MathUtils.damp(zoom, targetZoom, 10, dt);
    camera.position.copy(target).addScaledVector(look, -zoom);
    const minY = groundAt(camera.position.x, camera.position.z) + 0.35;
    if (camera.position.y < minY) camera.position.y = minY;
    camera.lookAt(target);
  }

  function update(dt) {
    if (!controls.isLocked) {
      character.update(dt, { speed: 0, grounded: true });
      return;
    }

    yaw = THREE.MathUtils.damp(yaw, targetYaw, 25, dt);
    pitch = THREE.MathUtils.damp(pitch, targetPitch, 25, dt);
    if (grip) {
      updateGripped(dt);
      placeCamera(dt);
      return;
    }
    stun = Math.max(0, stun - dt);

    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    right.set(Math.cos(yaw), 0, -Math.sin(yaw));

    move.set(0, 0, 0);
    let strafe = 0;
    if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(fwd);
    if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(fwd);
    if (keys.has('KeyD') || keys.has('ArrowRight')) { move.add(right); strafe += 1; }
    if (keys.has('KeyA') || keys.has('ArrowLeft')) { move.sub(right); strafe -= 1; }
    if (move.lengthSq() > 0) move.normalize();
    const chopping = bridge?.chop ?? null;
    if (stun > 0 || milk?.drinking || chopping !== null) move.set(0, 0, 0);

    // Wading (the deck of a bridge is dry).
    const inWater = feetPos.y < WATER_LEVEL - 0.2;
    // A plank is heavy: no running with it.
    const carrying = bridge?.carrying;
    const sprint = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !carrying;
    const speed = (sprint ? 8 : carrying ? 3.2 : 4.2) * (inWater ? 0.55 : 1);
    // Snappy starts, stops and air control.
    const accel = grounded ? 18 : 7;
    // While flying from a knock the farmer has no control over the arc.
    if (!(stun > 0 && !grounded)) {
      vel.x = THREE.MathUtils.damp(vel.x, move.x * speed, accel, dt);
      vel.z = THREE.MathUtils.damp(vel.z, move.z * speed, accel, dt);
    }
    vel.y -= 18 * dt;

    feetPos.x += vel.x * dt;
    feetPos.z += vel.z * dt;

    // A wagon rolling into the farmer sends them tumbling.
    if (wagon && stun <= 0) {
      const wv = wagon.velocity();
      if (wv.length() > 0.6) {
        for (const c of wagon.colliders()) {
          const dx = feetPos.x - c.x, dz = feetPos.z - c.z, d = Math.hypot(dx, dz);
          if (d < c.r + 0.45 && dx * wv.x + dz * wv.y > 0) {
            vel.set((dx / d) * 4 + wv.x, 5.5, (dz / d) * 4 + wv.y);
            grounded = false;
            stun = 1.6;
            character.tumble();
            break;
          }
        }
      }
    }

    // Chopping: step to just the right distance from the trunk for the blade to bite.
    const chopStand = chopping !== null ? bridge.chopTarget : null;
    if (chopStand) {
      const dx = feetPos.x - chopStand.x, dz = feetPos.z - chopStand.z, d = Math.hypot(dx, dz) || 1;
      feetPos.x = THREE.MathUtils.damp(feetPos.x, chopStand.x + (dx / d) * chopStand.stand, 10, dt);
      feetPos.z = THREE.MathUtils.damp(feetPos.z, chopStand.z + (dz / d) * chopStand.stand, 10, dt);
    }

    const prevX = feetPos.x, prevZ = feetPos.z;
    for (const list of [colliders, getDynamicColliders()]) for (const c of list) {
      const dx = feetPos.x - c.x, dz = feetPos.z - c.z;
      const d = Math.hypot(dx, dz), min = c.r + 0.35;
      if (d < min && d > 1e-4) { feetPos.x = c.x + (dx / d) * min; feetPos.z = c.z + (dz / d) * min; }
    }
    const r = Math.hypot(feetPos.x, feetPos.z);
    if (r > PLAY_RADIUS) { feetPos.x *= PLAY_RADIUS / r; feetPos.z *= PLAY_RADIUS / r; }

    // Holding the rope: it may hold the farmer back, and hauling on it pulls the wagon.
    // A torch in hand means no hauling (the rope still pays out and holds).
    if (fire?.holding) haul.x = haul.y = 0;
    else { haul.x = move.x; haul.y = move.z; }
    const roped = rope?.holding ? rope.constrain(feetPos, haul, sprint, milk?.power ?? 1) : null;

    const g = groundAt(feetPos.x, feetPos.z);
    feetPos.y += vel.y * dt;
    if (feetPos.y <= g) {
      if (!grounded) lastVerticalSpeed = vel.y;
      feetPos.y = g;
      vel.y = 0;
      grounded = true;
    } else if (feetPos.y > g + 0.08) grounded = false;
    else { feetPos.y = THREE.MathUtils.damp(feetPos.y, g, 20, dt); vel.y = Math.min(vel.y, 0); grounded = true; }

    const horizontal = Math.hypot(vel.x, vel.z);
    const walking = grounded && horizontal > 0.4;
    bobT += dt * horizontal * 2.2;
    bob = THREE.MathUtils.damp(bob, walking ? 1 : 0, 6, dt);
    roll = firstPerson ? THREE.MathUtils.damp(roll, -strafe * 0.012, 5, dt) : 0;

    // The character turns smoothly to face where it walks, or towards the tree while hauling.
    const hauling = roped?.hands;
    const chopAt = chopping !== null ? bridge.chopTarget : null;
    if (chopAt || hauling || horizontal > 0.3) {
      const want = chopAt ? Math.atan2(chopAt.x - feetPos.x, chopAt.z - feetPos.z) : hauling ? roped.toward : Math.atan2(vel.x, vel.z);
      let diff = want - facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      facing += diff * Math.min(1, dt * 20);
    }
    character.root.position.copy(feetPos);
    character.root.rotation.y = facing;
    if (hauling) {
      // Walking backwards away from the tree; treading on the spot when the wagon will not come.
      const moved = Math.hypot(feetPos.x - prevX, feetPos.z - prevZ) / Math.max(dt, 1e-4);
      const back = (feetPos.x - prevX) * Math.sin(facing) + (feetPos.z - prevZ) * Math.cos(facing) < 0;
      const speed = Math.max(moved, roped.pull * 0.7);
      character.update(dt, { speed, grounded, sprint, pose: 'rope', effort: roped.pull, dir: back || roped.pull > 0 ? -1 : 1, hands: roped.hands, torch: fire?.holding });
    } else character.update(dt, { speed: horizontal, grounded, sprint, verticalSpeed: grounded ? lastVerticalSpeed : vel.y, pose: milk?.drinking ? 'drink' : null, torch: fire?.holding,
      axe: bridge?.holdingAxe, chop: chopping, carry: carrying });
    if (grounded) lastVerticalSpeed = 0;

    placeCamera(dt);

    const fovTarget = baseFov + (sprint && horizontal > 4 ? 6 : 0);
    if (Math.abs(camera.fov - fovTarget) > 0.01) {
      camera.fov = THREE.MathUtils.damp(camera.fov, fovTarget, 4, dt);
      camera.updateProjectionMatrix();
    }
  }

  function spawn(x, z, lookX, lookZ, cameraBehind = false) {
    feetPos.set(x, groundAt(x, z), z);
    // A respawn mid-tumble or mid-fall would otherwise carry the old momentum to the new spot.
    vel.set(0, 0, 0);
    stun = 0;
    grounded = true;
    // Face the given point; the camera starts in front so the character is seen face on, or behind
    // them looking the same way.
    facing = Math.atan2(lookX - x, lookZ - z);
    yaw = targetYaw = facing + (cameraBehind ? Math.PI : 0);
    character.root.position.copy(feetPos);
    character.root.rotation.y = facing;
    placeCamera(0);
  }

  return { controls, update, spawn, position: feetPos, velocity: vel, get firstPerson() { return firstPerson; }, get grip() { return grip; } };
}
