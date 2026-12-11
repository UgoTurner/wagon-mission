import * as THREE from 'three';
import { groundHeight, surfaceHeight } from '../world/geography.js';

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

// Cartons of milk on the way, items like the rope and the chock: E to pick one up (it hangs at the hip),
// then E with nothing else to do to drink it, which makes the farmer stronger for a while.
// homes: [{ x, z, level }]: each carton lies hidden until its level (re)starts (restock()).
export function createMilk(scene, homes, actors, makeCarton = createCarton) {
  const cartons = homes.map(({ x, z, level }) => {
    // Lying in the grass it is shown well oversized so it can be spotted while exploring.
    const obj = makeCarton();
    obj.scale.setScalar(2.6);
    obj.rotation.y = 0.5;
    scene.add(obj);
    // spot.y: set when a farmer puts it down (it may be on the bridge deck); the ground otherwise.
    return { home: { x, z }, level, obj, spot: { x, z, y: null }, state: 'hidden', holder: null, drinkT: 0 };
  });
  // The one being drunk, tipped up with its spout at the lips.
  const inHand = makeCarton();
  inHand.scale.setScalar(1 / 0.65);
  const tilt = -1.15, len = 0.23 / 0.65;
  inHand.rotation.set(tilt, 0, 0);
  inHand.position.set(0, -Math.cos(tilt) * len, -Math.sin(tilt) * len);
  inHand.visible = false;

  // Seconds of boost left per farmer id.
  let boosts = {};
  let handOn = null;
  // On a guest the host times the drink and the boosts: they arrive through applySnapshot().
  let remote = false;
  const nearest = (p) => cartons.find((c) => c.state === 'ground' && Math.hypot(p.x - c.spot.x, p.z - c.spot.z) < REACH);
  const held = (actor, ...states) => cartons.find((c) => c.holder === actor && states.includes(c.state));

  function putDown(c, x, z, y) {
    Object.assign(c.spot, { x, z, y: surfaceHeight(x, z, y + 0.5) });
    c.state = 'ground';
    c.holder = null;
  }

  // E near a carton: pick it up. One at a time: the second would only stop the first being drunk.
  function pickUp(actor, p) {
    const c = nearest(p);
    if (!c || held(actor, 'carried', 'drinking')) return false;
    c.state = 'carried';
    c.holder = actor;
    return true;
  }
  // E with nothing else to do while carrying one: drink.
  function drink(actor) {
    const c = held(actor, 'carried');
    if (!c) return false;
    c.state = 'drinking';
    c.drinkT = 0;
    return true;
  }

  // The holder left: the carton lies where they stood.
  function releaseActor(id, p) {
    const c = held(id, 'carried', 'drinking');
    if (c) putDown(c, p.x, p.z, p.y ?? groundHeight(p.x, p.z));
  }

  // Tipped at the lips of the holder while drinking (carried, it only shows in the bag); nothing when that
  // actor is not registered (yet).
  function syncWorn() {
    const drinking = cartons.find((c) => c.state === 'drinking');
    const handTarget = drinking ? actors.get(drinking.holder) ?? null : null;
    if (handTarget !== handOn) {
      inHand.removeFromParent();
      handOn = handTarget;
      if (handTarget) handTarget.character.hold(inHand);
    }
    inHand.visible = handTarget !== null;
  }

  function update(dt) {
    for (const c of cartons) {
      c.obj.visible = c.state === 'ground';
      if (c.obj.visible) c.obj.position.set(c.spot.x, c.spot.y ?? groundHeight(c.spot.x, c.spot.z), c.spot.z);
    }
    syncWorn();
    if (remote) return;
    for (const c of cartons) {
      if (c.state !== 'drinking') continue;
      c.drinkT += dt;
      if (c.drinkT > DRINK_TIME) {
        c.state = 'gone';
        boosts[c.holder] = BOOST_TIME;
        c.holder = null;
      }
    }
    for (const id of Object.keys(boosts)) {
      boosts[id] -= dt;
      if (boosts[id] <= 0) delete boosts[id];
    }
  }

  const snapshot = () => ({
    boosts: { ...boosts },
    cartons: cartons.map(({ state, holder, spot }) => ({ state, holder, x: spot.x, y: spot.y, z: spot.z })),
  });

  const STATES = ['hidden', 'ground', 'carried', 'drinking', 'gone'];
  function applySnapshot(s) {
    if (!Array.isArray(s?.cartons)) return;
    s.cartons.forEach((e, i) => {
      const c = cartons[i];
      if (!c || !STATES.includes(e?.state)) return;
      if (e.state === 'drinking' && c.state !== 'drinking') c.drinkT = 0;
      c.state = e.state;
      c.holder = typeof e.holder === 'string' ? e.holder : null;
      if (Number.isFinite(e.x) && Number.isFinite(e.z)) Object.assign(c.spot, { x: e.x, z: e.z, y: Number.isFinite(e.y) ? e.y : null });
    });
    boosts = {};
    for (const [id, t] of Object.entries(s.boosts ?? {})) if (Number.isFinite(t)) boosts[id] = t;
    syncWorn();
  }

  // Back on the grass whenever its level (re)starts; the boosts end with the run they were drunk in.
  function restock(level) {
    for (const c of cartons) {
      if (c.level !== level) continue;
      Object.assign(c, { state: 'ground', holder: null });
      Object.assign(c.spot, c.home, { y: null });
    }
    boosts = {};
  }

  const boostLeft = (actor) => boosts[actor] ?? 0;

  return {
    pickUp, drink, update, releaseActor, snapshot, applySnapshot, boostLeft, restock, setRemote: (on) => { remote = on; },
    hint: (actor, p) => (nearest(p) && !held(actor, 'carried', 'drinking') ? 'E: pick up the milk' : ''),
    idleHint: (actor) => (held(actor, 'carried') ? 'E: drink the milk' : ''),
    drinking: (actor) => !!held(actor, 'drinking'),
    carried: (actor) => !!held(actor, 'carried'),
    // Debug: a carton if the actor has none, this level's first (the first level has none of its own).
    give: (actor, level) => {
      const free = cartons.filter((k) => k.state === 'ground' || k.state === 'hidden');
      const c = free.find((k) => k.level === level) ?? free[0];
      if (c && !held(actor, 'carried', 'drinking')) Object.assign(c, { state: 'carried', holder: actor });
    },
    power: (actor) => (boostLeft(actor) > 0 ? MILK_BOOST : 1),
  };
}
