import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, groundHeight, surfaceHeight, setDeck, CROSSING, WATER_LEVEL } from './geography.js';
import { createFellableTree } from './trees.js';

const DECK_Y = 1.02;
// Half the open span between the two jetties: one plank per lane and per half.
const GAP = 5;
// Where the jetties meet the banks (the bank is at deck height there).
const JETTY_END = 12.6;
const JETTY_HALF = 1.4;
// Lanes sit under the wagon's wheels (its track).
const LANE = 0.795;
// A little wider than a wheel: the wagon has to be steered straight across.
const PLANK_W = 0.62;
const PLANK_T = 0.08;
const PLANK_LEN = GAP + 0.3;
const HITS = 6;
const SWING = 0.75;
const IMPACT = 0.62;
const REACH = 1.5;

function woodTexture(base, grain) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 22; i++) {
    g.strokeStyle = grain;
    g.globalAlpha = 0.15 + Math.random() * 0.25;
    g.lineWidth = 1 + Math.random() * 2;
    const x = Math.random() * 64;
    g.beginPath();
    g.moveTo(x, 0);
    for (let y = 0; y <= 256; y += 32) g.lineTo(x + Math.sin(y * 0.03 + i) * 3, y);
    g.stroke();
  }
  // A couple of knots.
  g.globalAlpha = 0.5;
  for (let i = 0; i < 2; i++) {
    g.fillStyle = grain;
    g.beginPath();
    g.ellipse(10 + Math.random() * 44, 30 + Math.random() * 200, 3, 6, 0, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Across the river at the crossing: s runs along the bridge, + on the south bank where the wagon
// arrives, - on the north bank it heads for; l runs across it.
export function bridgeLayout() {
  const x0 = CROSSING.x, z0 = CROSSING.z;
  const A = CROSSING.tx > 0 ? { x: -CROSSING.tz, z: CROSSING.tx } : { x: CROSSING.tz, z: -CROSSING.tx };
  if (A.z < 0) { A.x = -A.x; A.z = -A.z; }
  const N = { x: -A.z, z: A.x };
  const toWorld = (s, l) => ({ x: x0 + A.x * s + N.x * l, z: z0 + A.z * s + N.z * l });
  const toLocal = (x, z) => {
    const dx = x - x0, dz = z - z0;
    return { s: dx * A.x + dz * A.z, l: dx * N.x + dz * N.z };
  };
  // Spots for the felling trees and the axe stump, on the south bank where the wagon arrives.
  return {
    toWorld, toLocal, JETTY_END,
    // Yaw (forward = (sin, cos)) pointing north across the bridge.
    northYaw: Math.atan2(-A.x, -A.z),
    trees: [toWorld(22, 10), toWorld(30, 5.5)],
    stump: toWorld(16, 4.5),
    // Near the bridge: keep rocks, bushes and flowers off it.
    blocks: (x, z) => {
      const { s, l } = toLocal(x, z);
      return Math.abs(s) < JETTY_END + 2.5 && Math.abs(l) < 3.5;
    },
  };
}

function createAxe() {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.78, 8), new THREE.MeshStandardMaterial({ color: '#a77d4f', roughness: 0.8 }));
  handle.position.y = 0.25;
  const steel = new THREE.MeshStandardMaterial({ color: '#8d9399', metalness: 0.7, roughness: 0.35 });
  const shape = new THREE.Shape([new THREE.Vector2(0, -0.035), new THREE.Vector2(0.15, -0.075), new THREE.Vector2(0.17, 0), new THREE.Vector2(0.15, 0.075), new THREE.Vector2(0, 0.035), new THREE.Vector2(-0.05, 0.03), new THREE.Vector2(-0.05, -0.03)]);
  const headGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
  headGeo.translate(0, 0, -0.0175);
  // Blade edge towards +z: down into the wood at the end of the swing.
  headGeo.rotateY(-Math.PI / 2);
  const head = new THREE.Mesh(headGeo, steel);
  head.position.y = 0.58;
  g.add(handle, head);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// Level 3: the bridge over the broad reach of the river. Only one plank still spans the gap between
// the two jetties; the second lane needs two new planks, sawn from one of the slim trees nearby,
// felled with the axe left in a stump. Planks are carried in both hands (the axe is put
// down for that) and laid with E. The deck is walkable; the wagon falls in if a wheel goes off it.
export function createBridge({ scene, character, uniforms, colliders, fire, actors }) {
  const L = bridgeLayout();
  const group = new THREE.Group();
  const origin = L.toWorld(0, 0);
  group.position.set(origin.x, 0, origin.z);
  const south = L.toWorld(1, 0);
  const bridgeRot = Math.atan2(-(south.z - origin.z), south.x - origin.x);
  group.rotation.y = bridgeRot;
  scene.add(group);

  const timber = new THREE.MeshStandardMaterial({ map: woodTexture('#7a5a3c', '#3e2a1a'), roughness: 0.9 });
  const weathered = new THREE.MeshStandardMaterial({ map: woodTexture('#857a6c', '#4a4038'), roughness: 0.95 });
  const fresh = new THREE.MeshStandardMaterial({ map: woodTexture('#d0a56c', '#8a6236'), roughness: 0.85 });

  // Jetties, piers and the old plank, merged per material.
  const timberParts = [], oldParts = [];
  const box = (list, sx, sy, sz, x, y, z, ry = 0) => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    geo.rotateY(ry);
    geo.translate(x, y, z);
    list.push(geo);
  };
  const post = (s, l, top) => {
    const p = L.toWorld(s, l);
    const bottom = Math.min(heightAt(p.x, p.z), WATER_LEVEL) - 0.6;
    const geo = new THREE.CylinderGeometry(0.1, 0.12, top - bottom, 8);
    geo.translate(s, (top + bottom) / 2, l);
    timberParts.push(geo);
  };
  const rng = (() => { let k = 7; return () => ((k = (k * 16807) % 2147483647) / 2147483647); })();
  for (const sg of [-1, 1]) {
    // Deck boards across the jetty, leaving a notch at the gap edge for the plank ends.
    for (let s = GAP + 0.32; s < JETTY_END; s += 0.31) {
      box(rng() < 0.25 ? oldParts : timberParts, 0.29, 0.07, JETTY_HALF * 2 - rng() * 0.15, sg * (s + 0.15), DECK_Y - 0.035, (rng() - 0.5) * 0.08, (rng() - 0.5) * 0.03);
    }
    for (const l of [-1, 1]) box(timberParts, JETTY_END - GAP + 0.2, 0.16, 0.14, sg * (GAP + JETTY_END) / 2, DECK_Y - 0.15, l * 1.0);
    box(timberParts, 0.36, 0.18, JETTY_HALF * 2 + 0.3, sg * (GAP + 0.12), DECK_Y - PLANK_T - 0.09, 0);
    for (const s of [GAP, GAP + 3.2, GAP + 6.2]) for (const l of [-1.2, 1.2]) post(sg * s, l, DECK_Y - 0.07);
  }
  // Middle pier: two posts and a cap the planks rest on.
  for (const l of [-1.2, 1.2]) post(0, l, DECK_Y - PLANK_T - 0.12);
  box(timberParts, 0.34, 0.18, 2.8, 0, DECK_Y - PLANK_T - 0.09, 0);
  // The one plank still spanning the gap, grey with age.
  box(oldParts, GAP * 2 + 0.3, PLANK_T, PLANK_W, 0, DECK_Y - PLANK_T / 2, -LANE);
  for (const [list, mat] of [[timberParts, timber], [oldParts, weathered]]) {
    const m = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(list), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // The two missing planks: slot 0 on the south half, slot 1 on the north half.
  const slots = [1, -1].map((sg) => ({ sg, plank: null, s: (sg * (GAP + 0.15)) / 2 }));
  const plankGeo = new THREE.BoxGeometry(PLANK_LEN, PLANK_T, PLANK_W);
  plankGeo.translate(0, PLANK_T / 2, 0);

  // Planks sawn from a felled tree: lying on the grass, carried, or laid in a slot.
  const planks = [];
  function makePlank() {
    const mesh = new THREE.Mesh(plankGeo, fresh);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    scene.add(mesh);
    const p = { mesh, state: 'none', holder: null, x: 0, z: 0, yaw: 0 };
    planks.push(p);
    return p;
  }
  // Held flat across the body in front of the farmer (body units are the unscaled character).
  function makeCarried() {
    const carried = new THREE.Mesh(plankGeo, fresh);
    carried.castShadow = true;
    carried.position.set(0, 0, PLANK_W / 2 + 0.03);
    const holder = new THREE.Group();
    holder.scale.setScalar(1 / 0.65);
    holder.add(carried);
    holder.visible = false;
    return holder;
  }

  // Axe: stuck in a stump to start with.
  const barkMat = new THREE.MeshStandardMaterial({ color: '#5e4630', roughness: 0.95 });
  const cutMat = new THREE.MeshStandardMaterial({ color: '#d9bf8f', roughness: 0.9 });
  const makeStump = (x, z, r, h) => {
    const g = new THREE.Group();
    const side = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.2, h, 12), barkMat);
    side.position.y = h / 2;
    const top = new THREE.Mesh(new THREE.CircleGeometry(r * 0.97, 12), cutMat);
    top.rotation.x = -Math.PI / 2;
    top.position.y = h + 0.002;
    g.add(side, top);
    g.position.set(x, groundHeight(x, z) - 0.03, z);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(g);
    return g;
  };
  const axeStump = makeStump(L.stump.x, L.stump.z, 0.34, 0.5);
  colliders.push({ x: L.stump.x, z: L.stump.z, r: 0.38 });
  const axeGround = createAxe();
  scene.add(axeGround);
  const axe = { state: 'stump', holder: null, x: 0, z: 0, yaw: 0 };

  // Held axe and carried plank meshes, one pair per actor, made when first needed and re-parented
  // when the actor's character changes.
  const rigs = new Map();
  function rigOf(id) {
    const a = actors.get(id);
    if (!a) return null;
    let rig = rigs.get(id);
    if (!rig) {
      const axeMesh = createAxe();
      axeMesh.scale.setScalar(1 / 0.65);
      axeMesh.visible = false;
      rig = { axe: axeMesh, plank: makeCarried(), actor: null };
      rigs.set(id, rig);
    }
    if (rig.actor !== a) {
      rig.actor = a;
      a.character.axeSpot.add(rig.axe);
      a.character.plankSpot.add(rig.plank);
    }
    return rig;
  }
  function syncHeld() {
    for (const rig of rigs.values()) rig.axe.visible = rig.plank.visible = false;
    if (axe.state === 'hand') {
      const rig = rigOf(axe.holder);
      if (rig) rig.axe.visible = true;
    }
    for (const pl of planks) {
      if (pl.state !== 'carried') continue;
      const rig = rigOf(pl.holder);
      if (rig) rig.plank.visible = true;
    }
  }

  // Slim ashes near the bridge, the only trees thin enough to fell.
  const trees = L.trees.map((spot, i) => {
    const t = createFellableTree(spot.x, spot.z, uniforms, 4100 + i * 13, { height: 7.5 + i, radius: 0.25 });
    scene.add(t.tree);
    const collider = { x: spot.x, z: spot.z, r: t.trunkR + 0.3 };
    colliders.push(collider);
    const stump = makeStump(spot.x, spot.z, t.trunkR * 1.05, 0.38);
    stump.visible = false;
    return { ...t, x: spot.x, z: spot.z, collider, stump, hits: 0, state: 'standing', angle: 0, omega: 0, t: 0, axis: new THREE.Vector3(), dir: new THREE.Vector2(), shake: 0 };
  });

  // Wood chips flying off at each blow.
  const CHIPS = 26;
  const chips = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(CHIPS * 3), 3)),
    new THREE.PointsMaterial({ color: '#e6cf9c', size: 0.05, transparent: true, depthWrite: false })
  );
  chips.frustumCulled = false;
  scene.add(chips);
  const chipVel = Array.from({ length: CHIPS }, () => new THREE.Vector3());
  let chipT = 9;
  function burstChips(x, y, z, away) {
    const pos = chips.geometry.attributes.position;
    for (let i = 0; i < CHIPS; i++) {
      pos.setXYZ(i, x, y, z);
      chipVel[i].set(away.x * (1 + Math.random() * 2) + (Math.random() - 0.5) * 1.6, 1 + Math.random() * 2.5, away.y * (1 + Math.random() * 2) + (Math.random() - 0.5) * 1.6);
    }
    chipT = 0;
  }

  const swings = new Map(); // actor id -> { t, tree, hit }
  // On a guest the host counts the blows and fells the trees: only the swing, shake and chips play here.
  let remote = false;
  const flat = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  const handsTaken = (actor) => fire?.holding(actor);
  // 'axe', the carried plank, or null.
  function heldOf(id) {
    if (axe.state === 'hand' && axe.holder === id) return 'axe';
    for (const pl of planks) if (pl.state === 'carried' && pl.holder === id) return pl;
    return null;
  }

  // Distance from p to a plank lying on the grass (it is long: measured to its middle line).
  function plankDistance(p, pl) {
    const dx = p.x - pl.x, dz = p.z - pl.z;
    const ax = Math.cos(pl.yaw), az = -Math.sin(pl.yaw);
    const along = THREE.MathUtils.clamp(dx * ax + dz * az, -PLANK_LEN / 2, PLANK_LEN / 2);
    return Math.hypot(dx - ax * along, dz - az * along);
  }
  // Runs every frame through hint(): a plain loop, no temporary arrays.
  function nearPlank(p) {
    let best, bestD = REACH;
    for (const pl of planks) {
      if (pl.state !== 'ground') continue;
      const d = plankDistance(p, pl);
      if (d < bestD) { best = pl; bestD = d; }
    }
    return best;
  }
  const axeDistance = (p) => (axe.state === 'hand' ? Infinity : flat(p, axe.state === 'stump' ? L.stump : axe));
  // The axe only when it is closer than any plank lying there.
  const nearAxe = (p) => {
    const pl = nearPlank(p);
    return axeDistance(p) < Math.min(REACH, pl ? plankDistance(p, pl) : Infinity);
  };
  const nearTree = (p) => trees.find((t) => t.state === 'standing' && flat(p, t) < t.trunkR + 1.7);
  // A free slot whose lane is within reach (measured to the slot's span along the lane).
  function nearSlot(p) {
    const { s, l } = L.toLocal(p.x, p.z);
    return slots.find((sl) => {
      if (sl.plank) return false;
      const lo = Math.min(0, sl.sg * GAP), hi = Math.max(0, sl.sg * GAP);
      const ds = s - THREE.MathUtils.clamp(s, lo, hi);
      return Math.hypot(ds, l - LANE) < 2.2;
    });
  }

  function interact(actor, p) {
    if (swings.has(actor)) return true;
    const held = heldOf(actor);
    if (held && held !== 'axe') {
      const slot = nearSlot(p);
      if (!slot) return false;
      layPlank(held, slot);
      return true;
    }
    if (held === 'axe') {
      const tree = nearTree(p);
      if (tree) { swings.set(actor, { t: 0, tree, hit: false }); return true; }
      const pl = nearPlank(p);
      if (pl) { putAxeDown(p); takePlank(actor, pl); return true; }
      return false;
    }
    if (handsTaken(actor)) return false;
    if (nearAxe(p)) { Object.assign(axe, { state: 'hand', holder: actor }); return true; }
    const pl = nearPlank(p);
    if (pl) { takePlank(actor, pl); return true; }
    return false;
  }

  function putAxeDown(p) {
    Object.assign(axe, { state: 'ground', holder: null, x: p.x + (Math.random() - 0.5) * 0.4, z: p.z + (Math.random() - 0.5) * 0.4, yaw: Math.random() * 6.28 });
  }
  function takePlank(actor, pl) {
    pl.state = 'carried';
    pl.holder = actor;
  }
  function layPlank(pl, slot) {
    pl.state = 'laid';
    pl.holder = null;
    slot.plank = pl;
    const c = L.toWorld(slot.s, LANE);
    Object.assign(pl, { x: c.x, z: c.z, yaw: bridgeRot });
  }

  // E with nothing else to do: put down whatever is in the hands (on dry ground or the deck only).
  function drop(actor, p, facing) {
    const held = heldOf(actor);
    if (!held || swings.has(actor)) return false;
    const x = p.x + Math.sin(facing) * 0.9, z = p.z + Math.cos(facing) * 0.9;
    if (surfaceHeight(x, z, p.y + 0.3) < WATER_LEVEL + 0.05) return false;
    if (held === 'axe') putAxeDown({ x, z });
    else Object.assign(held, { state: 'ground', holder: null, x, z, yaw: facing });
    return true;
  }

  // The holder left: whatever they carried lands where they stood.
  function releaseActor(id, p) {
    swings.delete(id);
    const held = heldOf(id);
    if (held === 'axe') putAxeDown(p);
    else if (held) Object.assign(held, { state: 'ground', holder: null, x: p.x, z: p.z, yaw: 0 });
  }

  function hint(actor, p) {
    if (swings.has(actor)) return '';
    const held = heldOf(actor);
    if (held && held !== 'axe') return nearSlot(p) ? 'E: lay the plank on the bridge' : 'Carrying a plank · E: put it down';
    if (held === 'axe') {
      const tree = nearTree(p);
      if (tree) return `E: chop (${HITS - tree.hits} blow${HITS - tree.hits > 1 ? 's' : ''} to go)`;
      if (nearPlank(p)) return 'E: put the axe down and pick up the plank';
      return '';
    }
    if (handsTaken(actor) && (nearAxe(p) || nearPlank(p))) return 'Hands full: set the torch down first';
    if (nearAxe(p)) return 'E: take the axe';
    if (nearPlank(p)) return 'E: pick up the plank';
    if (trees.some((t) => t.state === 'standing' && flat(p, t) < t.trunkR + 1.7)) return 'A slim tree: it could be felled with an axe';
    return '';
  }

  // Planks land beside the fallen trunk, along it.
  function saw(tree) {
    const d = tree.dir;
    for (const side of [-1, 1]) {
      const pl = planks.find((q) => q.state === 'none') ?? makePlank();
      const along = 1.6 + PLANK_LEN / 2;
      Object.assign(pl, { state: 'ground', x: tree.x + d.x * along - d.y * side * 0.55, z: tree.z + d.y * along + d.x * side * 0.55, yaw: Math.atan2(-d.y, d.x) });
    }
  }

  function setCollider(tree, on) {
    const i = colliders.indexOf(tree.collider);
    if (on && i < 0) colliders.push(tree.collider);
    else if (!on && i >= 0) colliders.splice(i, 1);
  }
  function startFall(tree, dx, dz) {
    tree.state = 'falling';
    // A zero or non-finite direction (farmer on the trunk, bad payload) would give a zero axis.
    const len = Math.hypot(dx, dz);
    if (Number.isFinite(len) && len > 1e-6) tree.dir.set(dx / len, dz / len);
    else tree.dir.set(0, -1);
    tree.axis.set(tree.dir.y, 0, -tree.dir.x);
    tree.angle = 0.02;
    tree.omega = 0.15;
    setCollider(tree, false);
    tree.stump.visible = true;
  }

  const tmp = new THREE.Vector3();
  const away = new THREE.Vector2();
  function update(dt, positionOf) {
    // The swings: the blow lands part way through, chips fly and the tree shivers.
    for (const [id, swing] of swings) {
      swing.t += dt;
      const tree = swing.tree;
      if (!swing.hit && swing.t / SWING >= IMPACT) {
        swing.hit = true;
        if (!remote) tree.hits++;
        tree.shake = 1;
        const p = positionOf?.(id);
        away.set(p ? p.x - tree.x : 0, p ? p.z - tree.z : 1);
        if (!(away.length() > 1e-6)) away.set(0, 1);
        away.normalize();
        burstChips(tree.x + away.x * tree.trunkR, groundHeight(tree.x, tree.z) + 0.45, tree.z + away.y * tree.trunkR, away);
        // Topples away from the farmer.
        if (!remote && tree.hits >= HITS && tree.state === 'standing') startFall(tree, -away.x, -away.y);
      }
      if (swing.t >= SWING) swings.delete(id);
    }

    for (const tree of trees) {
      if (tree.state === 'standing') {
        tree.shake = Math.max(0, tree.shake - dt * 3);
        const wob = Math.sin(tree.shake * 30) * 0.012 * tree.shake;
        tree.tree.rotation.set(wob, 0, wob * 0.6);
      } else if (tree.state === 'falling') {
        // Like a toppling pole: slow to start, faster and faster, then a small bounce on landing.
        tree.omega += (2.2 * Math.sin(tree.angle) + 0.1) * dt;
        tree.angle += tree.omega * dt;
        const rest = Math.PI / 2 - 0.08;
        if (tree.angle >= rest) {
          tree.angle = rest;
          tree.omega = -tree.omega * 0.18;
          if (Math.abs(tree.omega) < 0.15) { tree.state = 'down'; tree.t = 0; }
        }
        tree.tree.quaternion.setFromAxisAngle(tree.axis, tree.angle);
      } else if (tree.state === 'down') {
        tree.t += dt;
        // Sawn up where it lies: the trunk goes and two planks are left.
        if (tree.t > 1.2) {
          const k = Math.min(1, (tree.t - 1.2) / 0.5);
          tree.tree.scale.setScalar(Math.max(0.001, 1 - k));
          if (k >= 1 && !remote) { tree.state = 'gone'; tree.tree.visible = false; saw(tree); }
        }
      }
    }

    if (chipT < 2) {
      chipT += dt;
      const pos = chips.geometry.attributes.position;
      for (let i = 0; i < CHIPS; i++) {
        chipVel[i].y -= 9.8 * dt;
        tmp.set(pos.getX(i), pos.getY(i), pos.getZ(i)).addScaledVector(chipVel[i], dt);
        const g = groundHeight(tmp.x, tmp.z) + 0.02;
        if (tmp.y < g) { tmp.y = g; chipVel[i].set(0, 0, 0); }
        pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
      }
      pos.needsUpdate = true;
      chips.material.opacity = Math.max(0, 1 - Math.max(0, chipT - 1.2) / 0.8);
    }
    chips.visible = chipT < 2;

    syncHeld();
    axeGround.visible = axe.state !== 'hand';
    if (axe.state === 'stump') {
      // Head bitten into the stump top, handle sticking up at an angle.
      axeGround.position.set(L.stump.x, axeStump.position.y + 0.5 + 0.55, L.stump.z);
      axeGround.rotation.set(Math.PI - 0.45, 0.6, 0, 'YXZ');
    } else if (axe.state === 'ground') {
      axeGround.position.set(axe.x, groundHeight(axe.x, axe.z) + 0.04, axe.z);
      axeGround.rotation.set(0, axe.yaw, Math.PI / 2, 'YXZ');
    }
    for (const pl of planks) {
      pl.mesh.visible = pl.state === 'ground' || pl.state === 'laid';
      if (!pl.mesh.visible) continue;
      const y = pl.state === 'laid' ? DECK_Y - PLANK_T : surfaceHeight(pl.x, pl.z) + 0.005;
      pl.mesh.position.set(pl.x, y, pl.z);
      pl.mesh.rotation.set(0, pl.yaw, 0);
    }
  }

  // Level (re)start: trees standing again, axe back in its stump, no planks, the gap open.
  function reset() {
    swings.clear();
    Object.assign(axe, { state: 'stump', holder: null });
    slots.forEach((s) => { s.plank = null; });
    planks.forEach((p) => { p.state = 'none'; p.holder = null; });
    for (const t of trees) standUp(t);
  }
  function standUp(t) {
    Object.assign(t, { hits: 0, state: 'standing', angle: 0, omega: 0, t: 0, shake: 0 });
    t.tree.visible = true;
    t.tree.scale.setScalar(1);
    t.tree.quaternion.identity();
    t.stump.visible = false;
    setCollider(t, true);
  }

  const snapshot = () => ({
    axe: { state: axe.state, holder: axe.state === 'hand' ? axe.holder : null, x: axe.x, z: axe.z, yaw: axe.yaw },
    planks: planks.map((p) => ({ state: p.state, holder: p.state === 'carried' ? p.holder : null, x: p.x, z: p.z, yaw: p.yaw })),
    slots: slots.map((sl) => (sl.plank ? planks.indexOf(sl.plank) : null)),
    trees: trees.map((t) => ({ hits: t.hits, state: t.state, dir: [t.dir.x, t.dir.y] })),
    swings: Object.fromEntries([...swings].map(([id, sw]) => [id, { t: sw.t, tree: trees.indexOf(sw.tree) }])),
  });

  const TREE_ORDER = ['standing', 'falling', 'down', 'gone'];
  function applyTree(t, s) {
    if (s.state === 'standing') {
      if (t.state !== 'standing') standUp(t);
      t.hits = s.hits;
      return;
    }
    t.hits = s.hits;
    // Never step back: the local fall may be a little ahead of the snapshot.
    if (TREE_ORDER.indexOf(s.state) <= TREE_ORDER.indexOf(t.state)) return;
    if (t.state === 'standing') {
      startFall(t, s.dir[0], s.dir[1]);
      if (s.state === 'falling') return;
      // Fall missed: jump to where it would lie.
      t.angle = Math.PI / 2 - 0.08;
      t.tree.quaternion.setFromAxisAngle(t.axis, t.angle);
    }
    if (s.state === 'down') Object.assign(t, { state: 'down', t: 0 });
    else if (s.state === 'gone') {
      t.state = 'gone';
      t.tree.visible = false;
    }
  }

  function applySnapshot(s) {
    Object.assign(axe, { state: s.axe.state, holder: s.axe.holder, x: s.axe.x, z: s.axe.z, yaw: s.axe.yaw });
    while (planks.length < s.planks.length) makePlank();
    planks.forEach((p, i) => {
      const q = s.planks[i];
      if (q) Object.assign(p, q);
      else Object.assign(p, { state: 'none', holder: null });
    });
    slots.forEach((sl, i) => { sl.plank = s.slots[i] === null || s.slots[i] === undefined ? null : planks[s.slots[i]] ?? null; });
    trees.forEach((t, i) => { if (s.trees[i]) applyTree(t, s.trees[i]); });
    for (const id of [...swings.keys()]) if (!s.swings[id]) swings.delete(id);
    for (const [id, sw] of Object.entries(s.swings)) {
      if (swings.has(id) || !trees[sw.tree]) continue;
      // A blow already landed is in the tree's hits: do not count it twice.
      swings.set(id, { t: sw.t, tree: trees[sw.tree], hit: sw.t / SWING >= IMPACT });
    }
  }

  // Deck height under (x, z), or null: jetties full width, the gap only on its planks.
  function deckAt(x, z) {
    const { s, l } = L.toLocal(x, z);
    const as = Math.abs(s);
    if (as > JETTY_END) return null;
    if (as > GAP + 0.1) return Math.abs(l) < JETTY_HALF ? DECK_Y : null;
    const half = PLANK_W / 2 + 0.04;
    if (Math.abs(l + LANE) < half) return DECK_Y;
    const slot = slots[s >= 0 ? 0 : 1];
    if (slot.plank && Math.abs(l - LANE) < half) return DECK_Y;
    return null;
  }
  setDeck(deckAt);
  const inZone = (x, z) => {
    const { s, l } = L.toLocal(x, z);
    return Math.abs(s) < JETTY_END + 0.5 && Math.abs(l) < 4;
  };

  return {
    interact, drop, hint, update, reset, releaseActor, snapshot, applySnapshot, deckAt, inZone, layout: L,
    setRemote: (on) => { remote = on; },
    onDeck: (x, z) => deckAt(x, z) !== null,
    deckY: DECK_Y,
    busy: (actor) => !!heldOf(actor),
    holdingAxe: (actor) => heldOf(actor) === 'axe',
    carrying: (actor) => { const h = heldOf(actor); return !!h && h !== 'axe'; },
    chop: (actor) => { const sw = swings.get(actor); return sw ? Math.min(1, sw.t / SWING) : null; },
    // Where the farmer faces and stands while chopping.
    chopTarget: (actor) => { const sw = swings.get(actor); return sw ? { x: sw.tree.x, z: sw.tree.z, stand: sw.tree.trunkR + 0.78 } : null; },
    get planksLaid() { return slots.filter((s) => s.plank).length; },
  };
}
