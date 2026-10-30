import * as THREE from 'three';
import { groundHeight } from '../world/geography.js';

const REACH = 1.6;
const DRINK_TIME = 1.4;
// A help over a hard stretch, not enough to walk the wagon up any slope.
const BOOST_TIME = 20;
export const MILK_BOOST = 1.3;

function cartonTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f8f6f0';
  g.fillRect(0, 0, 128, 128);
  // Blue band, a little cow-spot pattern and the label.
  g.fillStyle = '#3f7fd0';
  g.fillRect(0, 84, 128, 44);
  g.fillStyle = '#1f1f24';
  for (const [x, y, r] of [[22, 22, 9], [92, 30, 12], [60, 14, 6], [104, 64, 7], [30, 62, 8]]) {
    g.beginPath();
    g.ellipse(x, y, r * 1.3, r, 0.4, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#ffffff';
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('MILK', 64, 116);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A carton with a gabled top, ~22 cm tall. Origin at its base.
function createCarton() {
  const g = new THREE.Group();
  const side = new THREE.MeshStandardMaterial({ map: cartonTexture(), roughness: 0.6 });
  const plain = new THREE.MeshStandardMaterial({ color: '#f8f6f0', roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.1), [side, side, plain, plain, side, side]);
  body.position.y = 0.08;
  g.add(body);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.0707, 0.05, 4, 1), plain);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1, 1, 1);
  roof.position.y = 0.185;
  g.add(roof);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.01), plain);
  fin.position.y = 0.215;
  g.add(fin);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// A carton of milk on the way, an item like the rope and the chock: E to pick it up (it hangs at the
// hip), then E with nothing else to do to drink it, which makes the farmer stronger for a while.
export function createMilk(scene, home, actors) {
  const spot = { x: home.x, z: home.z };
  // Lying in the grass it is shown well oversized so it can be spotted while exploring.
  const carton = createCarton();
  carton.scale.setScalar(2.6);
  carton.rotation.y = 0.5;
  scene.add(carton);
  // Carried at the left hip, against the shorts (body space is the unscaled body).
  const worn = createCarton();
  worn.scale.setScalar(0.8 / 0.65);
  worn.position.set(0.3, 0.36, 0.1);
  worn.rotation.set(0, 0.4, -0.15);
  worn.visible = false;
  // The one being drunk, tipped up with its spout at the lips.
  const inHand = createCarton();
  inHand.scale.setScalar(1 / 0.65);
  const tilt = -1.15, len = 0.23 / 0.65;
  inHand.rotation.set(tilt, 0, 0);
  inHand.position.set(0, -Math.cos(tilt) * len, -Math.sin(tilt) * len);
  inHand.visible = false;

  let state = 'hidden';
  let holder = null;
  let drinkT = 0;
  // Seconds of boost left per farmer id.
  let boosts = {};
  let wornOn = null, handOn = null;
  // On a guest the host times the drink and the boosts: they arrive through applySnapshot().
  let remote = false;
  const near = (p) => state === 'ground' && Math.hypot(p.x - spot.x, p.z - spot.z) < REACH;
  const mine = (actor) => holder === actor;

  // E near the carton: pick it up.
  function pickUp(actor, p) {
    if (!near(p)) return false;
    state = 'carried';
    holder = actor;
    return true;
  }
  // E with nothing else to do while carrying it: drink.
  function drink(actor) {
    if (state !== 'carried' || !mine(actor)) return false;
    state = 'drinking';
    drinkT = 0;
    return true;
  }

  // The holder left: the carton lies where they stood.
  function releaseActor(id, p) {
    if ((state !== 'carried' && state !== 'drinking') || holder !== id) return;
    Object.assign(spot, { x: p.x, z: p.z });
    state = 'ground';
    holder = null;
  }

  // Worn at the hip or tipped at the lips of the holder; nothing when that actor is not registered (yet).
  function syncWorn() {
    const who = actors.get(holder) ?? null;
    const wornTarget = state === 'carried' ? who : null;
    const handTarget = state === 'drinking' ? who : null;
    if (wornTarget !== wornOn) {
      worn.removeFromParent();
      wornOn = wornTarget;
      if (wornTarget) wornTarget.character.attach(worn);
    }
    if (handTarget !== handOn) {
      inHand.removeFromParent();
      handOn = handTarget;
      if (handTarget) handTarget.character.hold(inHand);
    }
    worn.visible = wornTarget !== null;
    inHand.visible = handTarget !== null;
  }

  function update(dt) {
    carton.visible = state === 'ground';
    if (carton.visible) carton.position.set(spot.x, groundHeight(spot.x, spot.z), spot.z);
    syncWorn();
    if (remote) return;
    if (state === 'drinking') {
      drinkT += dt;
      if (drinkT > DRINK_TIME) {
        state = 'gone';
        boosts[holder] = BOOST_TIME;
        holder = null;
      }
    }
    for (const id of Object.keys(boosts)) {
      boosts[id] -= dt;
      if (boosts[id] <= 0) delete boosts[id];
    }
  }

  function snapshot() {
    const copy = {};
    for (const id of Object.keys(boosts)) copy[id] = boosts[id];
    return { state, holder, boosts: copy, x: spot.x, z: spot.z };
  }

  function applySnapshot(s) {
    if (s.state === 'drinking' && state !== 'drinking') drinkT = 0;
    state = s.state;
    holder = s.holder ?? null;
    boosts = { ...s.boosts };
    if (Number.isFinite(s.x) && Number.isFinite(s.z)) Object.assign(spot, { x: s.x, z: s.z });
    syncWorn();
  }

  const boostLeft = (actor) => boosts[actor] ?? 0;

  return {
    pickUp, drink, update, releaseActor, snapshot, applySnapshot, boostLeft, setRemote: (on) => { remote = on; },
    hint: (actor, p) => (near(p) ? 'E: pick up the milk' : ''),
    // Shown when nothing else is on offer.
    idleHint: (actor) => (state === 'carried' && mine(actor) ? 'E: drink the milk' : ''),
    // Back on the grass whenever its level (re)starts, gone otherwise.
    set available(on) { state = on ? 'ground' : 'hidden'; holder = null; boosts = {}; Object.assign(spot, home); },
    drinking: (actor) => state === 'drinking' && mine(actor),
    power: (actor) => (boostLeft(actor) > 0 ? MILK_BOOST : 1),
  };
}
