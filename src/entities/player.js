import * as THREE from 'three';
import { surfaceHeight, WATER_LEVEL, keepInPlay } from '../world/geography.js';
import { PLANT_KEY } from '../game/interact.js';

const SENSITIVITY = 0.0021;
// Third-person camera distance: mouse wheel zooms a little in or out around the default.
const TPS_DISTANCE = 3.2;
const ZOOM_MIN = 2.2, ZOOM_MAX = 9;
const TPS_TARGET = 1.0;
// Sprinting at the wagon or on the rope is a burst for a hard spot: it tires the farmer.
const BURST_TIME = 4;
// Running about tires too, more slowly: a full bar lasts this long at a run.
const RUN_TIME = 8;
// About 0.7 m high with the 18 m/s² gravity below.
const JUMP_SPEED = 5;
const RECOVER_TIME = 6;
// Once spent, the farmer gets back this much before the next burst.
const BURST_RESTART = 0.3;

// Moves the little farmer; the camera follows behind. F grabs or lets go of the wagon.
// E (or the left button) calls onUse(position, facing, 0), G onUse(position, facing, PLANT_KEY), bag key n
// onUse(position, facing, n): the item chains run on whichever machine owns the items.

export function createPlayer(camera, domElement, colliders, getDynamicColliders, character, wagon, rope, milk, fire, bridge, actors, onUse) {
  const controls = new THREE.EventDispatcher();
  controls.isLocked = false;
  controls.lock = () => domElement.requestPointerLock();

  const keys = new Set();
  const vel = new THREE.Vector3();
  const feetPos = new THREE.Vector3();
  const lastInPlay = { x: 0, z: 0 };
  let jumpQueued = false;
  let grounded = true;
  let yaw = 0, pitch = -0.25, targetYaw = 0, targetPitch = -0.25;
  let facing = 0;
  const me = () => actors.self;
  let lastVerticalSpeed = 0;
  let grip = null, stun = 0, dead = false;
  const pressUse = (key = 0) => { if (controls.isLocked && !grip && !dead) onUse?.(feetPos, facing, key); };
  let stamina = 1, spent = false;
  let zoom = TPS_DISTANCE, targetZoom = TPS_DISTANCE;
  const baseFov = camera.fov;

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
    targetPitch = THREE.MathUtils.clamp(targetPitch - e.movementY * SENSITIVITY, -1.1, 0.45);
  });

  const bagKey = (e) => Number(/^Digit([1-5])$/.exec(e.code)?.[1] ?? 0);
  // e.code is layout independent, so ZQSD on AZERTY maps to the same codes as WASD.
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    // F grabs or lets go of the wagon.
    if (e.code === 'KeyF' && !e.repeat && controls.isLocked && !dead) toggleGrip();
    if (e.code === 'KeyE' && !e.repeat) pressUse();
    const key = bagKey(e);
    if (key && !e.repeat) pressUse(key);
    if (e.code === 'KeyG' && !e.repeat) pressUse(PLANT_KEY);
    if (e.code === 'Space' && controls.isLocked) {
      // The page would scroll.
      e.preventDefault();
      if (!e.repeat) jumpQueued = true;
    }
  });
  // The left button is a second E.
  domElement.addEventListener('mousedown', (e) => { if (e.button === 0) pressUse(); });
  addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });
  addEventListener('blur', () => { keys.clear(); });

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
  const look = new THREE.Vector3(), target = new THREE.Vector3();
  const haul = { x: 0, y: 0 };
  // Hauling intent while holding the rope (null otherwise): whoever runs the wagon turns it into force.
  const ropeHaul = { x: 0, y: 0, sprint: false, power: 1 };
  let hauling = null;

  // Grab the closest free place in reach: at the tailgate to push, on the drawbar tip to pull.
  // No rope in the hands, no torch, no axe or plank.
  const handsTaken = () => !!(rope?.holding(me()) || rope?.helping(me()) || fire?.holding(me()) || bridge?.busy(me()));
  function gripInReach(freeHands = true) {
    if (!wagon || wagon.falling || !grounded || stun > 0 || handsTaken() === freeHands) return null;
    let best = null, bestD = 1.4;
    for (const kind of ['push', 'pull']) for (const slot of wagon.freeSlots(kind)) {
      const p = wagon.gripPoint(kind, slot);
      const d = Math.hypot(p.x - feetPos.x, p.z - feetPos.z);
      if (d < bestD) { best = { kind, slot }; bestD = d; }
    }
    return best;
  }
  function toggleGrip() {
    if (grip) { wagon.release(grip); grip = null; return; }
    const best = gripInReach();
    if (!best) return;
    grip = wagon.grab(best.kind, best.slot);
    if (!grip) return;
    // Swing the camera round behind the farmer so the wagon is in view, not in the way.
    const behind = wagon.gripPoint(best.kind, best.slot).yaw + Math.PI;
    targetYaw += Math.atan2(Math.sin(behind - targetYaw), Math.cos(behind - targetYaw));
  }

  // Called once a frame: whether this frame's effort is a sprint, and the stamina it costs or gets back.
  function burst(dt, wanted, time = BURST_TIME) {
    if (stamina <= 0) spent = true;
    else if (stamina >= BURST_RESTART) spent = false;
    const on = wanted && !spent;
    stamina = THREE.MathUtils.clamp(stamina + (on ? -dt / time : dt / RECOVER_TIME), 0, 1);
    return on;
  }

  function updateGripped(dt) {
    // Thrown clear when the wagon goes into the river.
    if (wagon.falling) { wagon.release(grip); grip = null; burst(dt, false); return; }
    const drive = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const steer = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
    grip.drive = drive;
    grip.steer = steer;
    grip.sprint = burst(dt, keys.has('ShiftLeft') || keys.has('ShiftRight'));
    grip.power = milk?.power(me()) ?? 1;

    // Hands stay on the handle: the farmer is carried along with the wagon, unless that would
    // shove them into a rock or a tree, in which case they lose their grip.
    const gp = wagon.gripPoint(grip.kind, grip.slot);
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
    animate(dt, { speed: Math.max(Math.abs(v), tread), grounded: true, pose: grip.kind, effort: Math.abs(drive), dir, hands: wagon.handPoints(grip.kind, grip.slot), floor });
  }

  // The plain part of the last animation state, for other players' screens (torch, axe and carry are
  // what the character shows in hand).
  const ANIM_DEFAULTS = { speed: 0, grounded: true, sprint: false, verticalSpeed: 0, pose: null, effort: 0, dir: 1, torch: false, axe: false, carry: false, crank: null };
  const anim = { ...ANIM_DEFAULTS };
  function animate(dt, opts) {
    for (const k in anim) anim[k] = opts[k] ?? ANIM_DEFAULTS[k];
    character.update(dt, opts);
  }

  function groundAt(x, z) {
    return Math.max(surfaceHeight(x, z, feetPos.y), WATER_LEVEL - 0.6);
  }

  // Over the usual view: a wide shot towards the next flag while a level's win is celebrated, and the
  // shake of a bump or a thud nearby.
  let shake = 0, shakeT = 0;
  let reveal = false, revealK = 0;
  const revealPos = new THREE.Vector3(), revealLook = new THREE.Vector3();
  const usualLook = new THREE.Quaternion(), wideLook = new THREE.Quaternion();
  // from: the wagon at the flag just won; to: the next flag. null ends it.
  function setReveal(from, to) {
    if (!from || !to) { reveal = false; return; }
    if (reveal) return;
    reveal = true;
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz) || 1;
    revealPos.set(from.x - (dx / d) * 8, 0, from.z - (dz / d) * 8);
    revealPos.y = Math.max(groundAt(revealPos.x, revealPos.z) + 1.5, from.y + 4.5);
    revealLook.set(from.x + (dx / d) * 14, from.y + 1.2, from.z + (dz / d) * 14);
  }
  function placeCamera(dt, focus = feetPos) {
    placeUsual(dt, focus);
    revealK = THREE.MathUtils.damp(revealK, reveal ? 1 : 0, 2.4, dt);
    if (revealK > 0.002) {
      const k = THREE.MathUtils.smoothstep(revealK, 0, 1);
      usualLook.copy(camera.quaternion);
      camera.position.lerp(revealPos, k);
      camera.lookAt(revealLook);
      wideLook.copy(camera.quaternion);
      camera.quaternion.slerpQuaternions(usualLook, wideLook, k);
    }
    if (shake > 0.002) {
      shakeT += dt * 38;
      camera.position.x += Math.sin(shakeT * 1.3) * shake * 0.025;
      camera.position.y += Math.sin(shakeT * 1.7 + 1) * shake * 0.035;
      camera.rotateZ(Math.sin(shakeT) * shake * 0.006);
      shake = THREE.MathUtils.damp(shake, 0, 7, dt);
    }
  }
  function placeUsual(dt, focus) {
    // Orbit behind the character; never dip under the terrain.
    look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    target.set(focus.x, focus.y + TPS_TARGET, focus.z);
    zoom = THREE.MathUtils.damp(zoom, targetZoom, 10, dt);
    camera.position.copy(target).addScaledVector(look, -zoom);
    const minY = groundAt(camera.position.x, camera.position.z) + 0.35;
    if (camera.position.y < minY) camera.position.y = minY;
    camera.lookAt(target);
  }

  // Fallen: no control, hands off the wagon, lying where they dropped; the camera watches the wagon.
  function updateDead(dt) {
    if (grip) { wagon.release(grip); grip = null; }
    burst(dt, false);
    yaw = THREE.MathUtils.damp(yaw, targetYaw, 25, dt);
    pitch = THREE.MathUtils.damp(pitch, targetPitch, 25, dt);
    vel.x = THREE.MathUtils.damp(vel.x, 0, 12, dt);
    vel.z = THREE.MathUtils.damp(vel.z, 0, 12, dt);
    vel.y -= 18 * dt;
    feetPos.x += vel.x * dt;
    feetPos.z += vel.z * dt;
    keepInPlay(feetPos, lastInPlay);
    const g = groundAt(feetPos.x, feetPos.z);
    feetPos.y += vel.y * dt;
    if (feetPos.y <= g) { feetPos.y = g; vel.y = 0; grounded = true; }
    character.root.position.copy(feetPos);
    character.root.rotation.y = facing;
    animate(dt, { speed: 0, grounded: true });
    placeCamera(dt, wagon.root.position);
  }

  function update(dt) {
    hauling = null;
    if (dead) { updateDead(dt); return; }
    if (!controls.isLocked) {
      animate(dt, { speed: 0, grounded: true });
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
    if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(fwd);
    if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(fwd);
    if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right);
    if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right);
    if (move.lengthSq() > 0) move.normalize();
    const chopping = bridge?.chop(me()) ?? null;
    if (stun > 0 || milk?.drinking(me()) || chopping !== null) move.set(0, 0, 0);

    // Wading (the deck of a bridge is dry).
    const inWater = feetPos.y < WATER_LEVEL - 0.2;
    // A plank is heavy: no running with it.
    const carrying = bridge?.carrying(me());
    // Hauling on the rope is a burst; running about drains the same bar more slowly.
    const leadsRope = !!rope?.holding(me()), holdsRope = leadsRope || !!rope?.helping(me());
    const sprint = burst(dt, (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !carrying && (holdsRope || move.lengthSq() > 0), holdsRope ? BURST_TIME : RUN_TIME);
    const speed = (sprint ? 8 : carrying ? 3.2 : 4.2) * (inWater ? 0.55 : 1);
    // Snappy starts, stops and air control.
    const accel = grounded ? 18 : 7;
    // While flying from a knock the farmer has no control over the arc.
    if (!(stun > 0 && !grounded)) {
      vel.x = THREE.MathUtils.damp(vel.x, move.x * speed, accel, dt);
      vel.z = THREE.MathUtils.damp(vel.z, move.z * speed, accel, dt);
    }
    vel.y -= 18 * dt;
    // No jumping with a plank, the axe busy, the milk at the lips or from a knock.
    if (jumpQueued && grounded && stun <= 0 && !carrying && chopping === null && !milk?.drinking(me())) {
      vel.y = JUMP_SPEED;
      grounded = false;
    }
    jumpQueued = false;

    feetPos.x += vel.x * dt;
    feetPos.z += vel.z * dt;

    // A wagon rolling into the farmer sends them tumbling.
    const hit = wagon && stun <= 0 ? wagon.knock(feetPos.x, feetPos.z) : null;
    if (hit) {
      vel.set(hit.x, hit.y, hit.z);
      grounded = false;
      stun = 1.6;
      character.tumble();
    }

    // Chopping: step to just the right distance from the trunk for the blade to bite.
    const chopStand = chopping !== null ? bridge.chopTarget(me()) : null;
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
    keepInPlay(feetPos, lastInPlay);

    // Holding the rope: it may hold the farmer back, and hauling on it pulls the wagon.
    // A torch in hand means no hauling (the rope still pays out and holds).
    if (fire?.holding(me())) haul.x = haul.y = 0;
    else { haul.x = move.x; haul.y = move.z; }
    const ropeSprint = sprint && holdsRope;
    const roped = leadsRope ? rope.limitFeet(feetPos, haul) : holdsRope ? rope.follow(me(), feetPos, haul) : null;
    hauling = roped ? Object.assign(ropeHaul, { x: haul.x, y: haul.y, sprint: ropeSprint, power: milk?.power(me()) ?? 1 }) : null;

    const g = groundAt(feetPos.x, feetPos.z);
    feetPos.y += vel.y * dt;
    if (feetPos.y <= g) {
      if (!grounded) lastVerticalSpeed = vel.y;
      feetPos.y = g;
      vel.y = 0;
      grounded = true;
    // Rising (a jump) must not be snapped back down on a fast frame.
    } else if (feetPos.y > g + 0.08 || vel.y > 0) grounded = false;
    else { feetPos.y = THREE.MathUtils.damp(feetPos.y, g, 20, dt); vel.y = Math.min(vel.y, 0); grounded = true; }

    const horizontal = Math.hypot(vel.x, vel.z);

    // The character turns smoothly to face where it walks, or towards the tree while hauling.
    const onRope = roped?.hands;
    const chopAt = chopping !== null ? bridge.chopTarget(me()) : null;
    if (chopAt || onRope || horizontal > 0.3) {
      const want = chopAt ? Math.atan2(chopAt.x - feetPos.x, chopAt.z - feetPos.z) : onRope ? roped.toward : Math.atan2(vel.x, vel.z);
      let diff = want - facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      facing += diff * Math.min(1, dt * 20);
    }
    character.root.position.copy(feetPos);
    character.root.rotation.y = facing;
    if (onRope) {
      // Walking backwards away from the tree; treading on the spot when the wagon will not come.
      const moved = Math.hypot(feetPos.x - prevX, feetPos.z - prevZ) / Math.max(dt, 1e-4);
      const back = (feetPos.x - prevX) * Math.sin(facing) + (feetPos.z - prevZ) * Math.cos(facing) < 0;
      const speed = Math.max(moved, roped.pull * 0.7);
      // At the winch the farmer stands still and turns the crank.
      if (roped.crank !== undefined) animate(dt, { speed: 0, grounded, sprint, pose: 'crank', effort: roped.pull, crank: roped.crank, hands: roped.hands });
      else animate(dt, { speed, grounded, sprint, pose: 'rope', effort: roped.pull, dir: back || roped.pull > 0 ? -1 : 1, hands: roped.hands, torch: fire?.holding(me()) });
    } else animate(dt, { speed: horizontal, grounded, sprint, verticalSpeed: grounded ? lastVerticalSpeed : vel.y, pose: milk?.drinking(me()) ? 'drink' : null, torch: fire?.holding(me()),
      axe: bridge?.holdingAxe(me()), chop: chopping, carry: carrying });
    if (grounded) lastVerticalSpeed = 0;

    placeCamera(dt);

    const fovTarget = baseFov + (sprint && horizontal > 4 ? 6 : 0);
    if (Math.abs(camera.fov - fovTarget) > 0.01) {
      camera.fov = THREE.MathUtils.damp(camera.fov, fovTarget, 4, dt);
      camera.updateProjectionMatrix();
    }
  }

  function setDead(on) {
    dead = on;
    if (!on) stun = 0;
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

  return { controls, update, spawn, setDead, setReveal, shake: (amount) => { shake = Math.min(1, Math.max(shake, amount)); }, anim, get dead() { return dead; }, get haul() { return hauling; }, position: feetPos, velocity: vel, get facing() { return facing; }, get grip() { return grip; }, get stamina() { return stamina; }, get sprintSpent() { return spent; }, get canGrip() { return !grip && !dead && !!gripInReach(); },
    // At a handle with the hands full: something has to be put down first.
    get gripBlocked() { return !grip && !dead && !!gripInReach(false); } };
}
