import * as THREE from 'three';
import { groundHeight, WATER_LEVEL } from '../world/geography.js';
import { setFurTorch } from '../entities/character.js';

const MATCHES = 5;
const BRANCHES = 10;
// One branch in two (alternately) gets a swarm of fireflies at night.
const SWARM_EVERY = 2;
const TORCH_LIFE = 180;
const REACH = 1.3;
const CART_REACH = 1.9;
const TORCH_COLOR = new THREE.Color('#ffa24a');
const FIREFLY_GLOW = new THREE.Color('#9fd04a');

function flameTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 92, 2, 32, 80, 60);
  grad.addColorStop(0, 'rgba(255, 250, 210, 1)');
  grad.addColorStop(0.25, 'rgba(255, 196, 80, 0.95)');
  grad.addColorStop(0.6, 'rgba(255, 110, 30, 0.45)');
  grad.addColorStop(1, 'rgba(255, 60, 10, 0)');
  g.fillStyle = grad;
  // Teardrop: wide at the bottom, licking up to a point.
  g.beginPath();
  g.moveTo(32, 4);
  g.bezierCurveTo(52, 50, 60, 80, 32, 124);
  g.bezierCurveTo(4, 80, 12, 50, 32, 4);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function barkMaterial() {
  return new THREE.MeshStandardMaterial({ color: '#6b4a2e', roughness: 0.95 });
}

// A fallen branch lying in the grass: a bent main stick with a fork, a few twigs and some dry leaves.
// Its bark gets its own material so it can glow faintly under fireflies at night.
function createBranch(rng) {
  const g = new THREE.Group();
  const bark = barkMaterial();
  const stick = (from, to, r0, r1) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), 6), bark);
    m.position.copy(a).lerp(b, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    m.castShadow = true;
    g.add(m);
  };
  stick([-0.5, 0.04, 0], [0, 0.05, 0.04], 0.04, 0.032);
  stick([0, 0.05, 0.04], [0.48, 0.05, -0.03], 0.032, 0.016);
  stick([0.05, 0.05, 0.04], [0.32, 0.12, 0.26], 0.02, 0.01);
  for (let i = 0; i < 4; i++) {
    const x = -0.35 + i * 0.22, side = i % 2 ? 1 : -1;
    stick([x, 0.05, 0.02 * side], [x + 0.1, 0.1 + rng() * 0.06, side * (0.12 + rng() * 0.06)], 0.009, 0.004);
  }
  const leafMat = new THREE.MeshStandardMaterial({ color: '#8a7a3a', roughness: 0.9, side: THREE.DoubleSide });
  for (let i = 0; i < 5; i++) {
    const leaf = new THREE.Mesh(new THREE.CircleGeometry(0.035, 6), leafMat);
    leaf.scale.y = 1.7;
    leaf.position.set(0.15 + rng() * 0.35, 0.09 + rng() * 0.05, (rng() - 0.5) * 0.35);
    leaf.rotation.set(-Math.PI / 2 + (rng() - 0.5), rng() * 6, 0);
    g.add(leaf);
  }
  g.userData.bark = bark;
  return g;
}

// A little swarm of fireflies circling a branch at night, lighting it up for the player to find.
function createSwarm(glowMap) {
  const n = 14;
  const pts = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)),
    new THREE.PointsMaterial({ map: glowMap, color: '#d4ff6a', size: 0.22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  );
  pts.frustumCulled = false;
  pts.userData.seeds = Array.from({ length: n }, (_, i) => [Math.random() * 6.28, 0.25 + Math.random() * 0.35, 0.15 + Math.random() * 0.4, 0.6 + Math.random() * 0.8, i]);
  return pts;
}

// A torch: a stick with a pitch-soaked wrap at the top and a flickering flame. Origin at its foot.
function createTorch(flameMap) {
  const g = new THREE.Group();
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.55, 7), barkMaterial());
  stick.position.y = 0.275;
  const wrap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.034, 0.1, 8), new THREE.MeshStandardMaterial({ color: '#2a1d14', roughness: 1 }));
  wrap.position.y = 0.55;
  g.add(stick, wrap);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const flames = [0.34, 0.22].map((size, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameMap, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: i ? '#fff2c0' : '#ffffff' }));
    s.scale.set(size * 0.55, size, 1);
    s.position.y = 0.6 + size * 0.42;
    g.add(s);
    return s;
  });
  g.userData.flames = flames;
  return g;
}

// Matches, branches and torches. Pick up the box of matches (they go in the finder's own bag); by a branch on the
// ground, E uses a match to make a torch, held in the right hand (no pushing or hauling then), one per actor.
// E by the wagon sets it in a holder on the front corner to free the hands, E again takes it back. A torch
// burns for three minutes.
export function createFire({ scene, wagon, actors, packs, uniforms, matchesSpot, route, obstacles }) {
  const flameMap = flameTexture();

  // Boxes of matches lying by the other items.
  const boxes = [];
  function addMatchBox(x, z, count = MATCHES) {
    const obj = new THREE.Group();
    const boxBody = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.07), new THREE.MeshStandardMaterial({ color: '#c8352a', roughness: 0.7 }));
    const label = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.036, 0.045), new THREE.MeshStandardMaterial({ color: '#f2d64b', roughness: 0.7 }));
    obj.add(boxBody, label);
    obj.position.set(x, groundHeight(x, z) + 0.018, z);
    obj.rotation.y = 0.7;
    obj.scale.setScalar(1.6);
    scene.add(obj);
    const box = { id: boxes.length, obj, count, taken: false };
    boxes.push(box);
    return box;
  }

  const logs = [];
  const swarms = [];
  const glowMap = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(c);
  })();
  let seed = 3;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  function addBranch(x, z, swarm = false) {
    const obj = createBranch(rng);
    obj.position.set(x, groundHeight(x, z) + 0.01, z);
    obj.rotation.y = logs.length * 1.7;
    scene.add(obj);
    const log = { id: logs.length, obj };
    logs.push(log);
    if (swarm) {
      const sw = createSwarm(glowMap);
      sw.position.copy(obj.position);
      sw.userData.branch = obj;
      scene.add(sw);
      swarms.push(sw);
    }
    return log;
  }

  addMatchBox(matchesSpot.x, matchesSpot.z, MATCHES);
  // Branches scattered beside the level routes, alternating sides, clear of trees, rocks and water.
  const total = route.reduce((s, seg) => s + seg.length, 0);
  for (let i = 0; i < BRANCHES; i++) {
    let d = ((i + 0.6) / BRANCHES) * total, seg = 0;
    while (d > route[seg].length) { d -= route[seg].length; seg++; }
    const { a, b, length } = route[seg];
    const ux = (b.x - a.x) / length, uz = (b.z - a.z) / length;
    for (let tries = 0; tries < 12; tries++) {
      const side = (i % 2 ? 1 : -1) * (3 + tries * 0.8);
      const x = a.x + ux * d - uz * side, z = a.z + uz * d + ux * side;
      if (groundHeight(x, z) < WATER_LEVEL + 0.3 || obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + 1)) continue;
      addBranch(x, z, i % SWARM_EVERY === 0);
      break;
    }
  }

  // Torch holder on the wagon's front left corner post (cart space).
  const mountLocal = new THREE.Vector3(-0.66, 1.4, 1.3);
  const torches = [];
  let nextTorchId = 0;
  // On a guest the host burns the torches down: their life arrives through applySnapshot().
  let remote = false;

  // Two point lights shared by the torches (a fixed count avoids shader recompiles).
  const lights = [0, 1].map(() => {
    const l = new THREE.PointLight(TORCH_COLOR, 0, 16, 1.5);
    scene.add(l);
    return l;
  });

  // Held torches live in their holder's (scaled) body space.
  const inHand = (tr, spot) => { spot.add(tr.obj); tr.obj.position.set(0, 0, 0); tr.obj.rotation.set(0, 0, 0); tr.obj.scale.setScalar(1 / 0.65); };
  // A held torch follows its holder; with no registered holder it is out of the scene.
  const syncHand = (tr) => {
    const spot = actors.get(tr.holder)?.character.torchSpot ?? null;
    if (spot === tr.spot) return;
    tr.spot = spot;
    if (spot) inHand(tr, spot); else tr.obj.removeFromParent();
  };
  const mount = (tr) => {
    tr.where = 'cart';
    tr.holder = null;
    tr.spot = null;
    wagon.root.children[0].add(tr.obj);
    tr.obj.position.copy(mountLocal);
    tr.obj.rotation.set(0, 0, 0);
    tr.obj.scale.setScalar(1);
  };
  const putInHand = (tr, actor) => { tr.where = 'hand'; tr.holder = actor; tr.spot = null; syncHand(tr); };
  const putOnGround = (tr, x, z) => {
    tr.where = 'ground';
    tr.holder = null;
    tr.spot = null;
    tr.x = x;
    tr.z = z;
    scene.add(tr.obj);
    tr.obj.position.set(x, groundHeight(x, z) - 0.1, z);
    tr.obj.rotation.set((Math.random() - 0.5) * 0.15, 0, (Math.random() - 0.5) * 0.15);
    tr.obj.scale.setScalar(1);
  };
  const newTorch = (id, life) => ({ id, obj: createTorch(flameMap), life, where: 'hand', holder: null, spot: null, x: 0, z: 0, pos: new THREE.Vector3(), power: 0, dist: 0, phase: Math.random() * 10 });
  const disposeTorch = (tr) => {
    tr.obj.removeFromParent();
    // Each torch has its own geometries and materials (sprites share three's geometry and the flame map).
    tr.obj.traverse((o) => { if (o.isMesh) o.geometry.dispose(); o.material?.dispose(); });
  };

  const flat = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
  // Torch on/off the wagon only from its sides, so it never clashes with the push and pull handles.
  const besideCart = (p) => {
    const y = wagon.state.yaw, dx = p.x - wagon.root.position.x, dz = p.z - wagon.root.position.z;
    const across = dx * Math.cos(y) - dz * Math.sin(y), along = dx * Math.sin(y) + dz * Math.cos(y);
    return Math.abs(along) < 1.5 && Math.abs(across) > 0.6 && Math.abs(across) < CART_REACH + 0.6;
  };
  const heldBy = (actor) => torches.find((t) => t.where === 'hand' && t.holder === actor);
  const nearLog = (p) => logs.find((l) => l.obj.visible && flat(p, l.obj.position) < REACH);
  const nearBox = (p) => boxes.find((b) => !b.taken && flat(p, b.obj.position) < REACH);
  const mounted = () => torches.find((t) => t.where === 'cart');
  // A torch planted in the ground within reach.
  const planted = (p) => torches.find((t) => t.where === 'ground' && flat(p, t) < REACH);

  // The headlight takes the holder's place: no torch goes on the wagon any more.
  const lampFitted = () => wagon.state.upgrades.headlight > 0;

  function interact(actor, p) {
    const held = heldBy(actor);
    // Torch in hand beside the wagon: it goes on the wagon; if one is already there, they swap.
    if (held && besideCart(p) && !lampFitted()) {
      const old = mounted();
      mount(held);
      if (old) putInHand(old, actor);
      return true;
    }
    const box = nearBox(p);
    if (box) {
      box.taken = true;
      box.obj.visible = false;
      packs.add(actor, 'matches', box.count);
      return true;
    }
    const stuck = !held && planted(p);
    if (stuck) {
      putInHand(stuck, actor);
      return true;
    }
    return false;
  }

  // Bag key 1: strike a match on the branch at the farmer's feet.
  const canLight = (actor, p) => !heldBy(actor) && packs.count(actor, 'matches') > 0 && !!nearLog(p);

  function light(actor, p) {
    const log = canLight(actor, p) && nearLog(p);
    if (!log || !packs.take(actor, 'matches', 1)) return false;
    log.obj.visible = false;
    const t = newTorch(nextTorchId++, TORCH_LIFE);
    putInHand(t, actor);
    torches.push(t);
    return true;
  }

  // G: plant the torch in the ground just ahead, still burning, so the hands are
  // free again (to push, or because the wagon already has one).
  function plant(actor, p, facing) {
    const held = heldBy(actor);
    if (!held) return false;
    const x = p.x + Math.sin(facing) * 0.6, z = p.z + Math.cos(facing) * 0.6;
    if (groundHeight(x, z) < WATER_LEVEL + 0.05) return false;
    putOnGround(held, x, z);
    return true;
  }

  // The holder left: their torch stays burning where they stood.
  function releaseActor(id, p) {
    const held = heldBy(id);
    if (held) putOnGround(held, p.x, p.z);
  }

  // Lowest priority for E: take the torch back off the wagon.
  function takeBack(actor, p) {
    const t = mounted();
    if (heldBy(actor) || !t || !besideCart(p)) return false;
    putInHand(t, actor);
    return true;
  }

  // What E does with the torch in hand; interact() tries it before anything on the ground.
  const handHint = (actor, p) => {
    if (!heldBy(actor) || !besideCart(p) || lampFitted()) return '';
    return mounted() ? 'E: swap with the wagon’s torch' : 'E: mount the torch on the wagon';
  };
  function hint(actor, p) {
    if (nearBox(p)) return 'E: pick up the matches';
    if (!heldBy(actor) && planted(p)) return 'E: take the torch';
    return '';
  }
  const lightHint = (actor, p) => {
    if (heldBy(actor) || !nearLog(p)) return '';
    const matches = packs.count(actor, 'matches');
    return matches > 0 ? `1: light a torch (${matches} match${matches > 1 ? 'es' : ''})` : 'A branch: you need matches to light it';
  };
  // takeBack() comes late in the E chain, so its hint is asked separately.
  const takeBackHint = (actor, p) => (!heldBy(actor) && mounted() && besideCart(p) ? 'E: take the torch' : '');

  // Every burning torch in world space, for the wolves; the headlight keeps them off like a torch on the wagon.
  const world = new THREE.Vector3();
  const lit = () => {
    const out = torches.filter((t) => t.where !== 'hand' || t.spot).map((t) => {
      t.obj.getWorldPosition(world);
      return { x: world.x, z: world.z, where: t.where };
    });
    if (lampFitted()) {
      wagon.headlight.root.getWorldPosition(world);
      out.push({ x: world.x, z: world.z, where: 'cart' });
    }
    return out;
  };

  const snapshot = () => ({
    torches: torches.map((t) => ({ id: t.id, life: t.life, where: t.where, holder: t.holder, x: t.x, z: t.z })),
    usedBranches: logs.filter((l) => !l.obj.visible).map((l) => l.id),
    takenBoxes: boxes.filter((b) => b.taken).map((b) => b.id),
  });

  function applySnapshot(s) {
    const ids = new Set(s.torches.map((t) => t.id));
    for (let i = torches.length - 1; i >= 0; i--) {
      if (!ids.has(torches[i].id)) { disposeTorch(torches[i]); torches.splice(i, 1); }
    }
    for (const d of s.torches) {
      let tr = torches.find((t) => t.id === d.id);
      if (!tr) { tr = newTorch(d.id, d.life); torches.push(tr); }
      tr.life = d.life;
      if (d.where === 'cart') { if (tr.where !== 'cart') mount(tr); }
      // Planting picks a random tilt: only plant again when it moved, or the torch would jitter.
      else if (d.where === 'ground') { if (tr.where !== 'ground' || tr.x !== d.x || tr.z !== d.z) putOnGround(tr, d.x, d.z); }
      else putInHand(tr, d.holder);
    }
    nextTorchId = Math.max(nextTorchId, ...s.torches.map((t) => t.id + 1));
    for (const l of logs) l.obj.visible = !s.usedBranches.includes(l.id);
    for (const b of boxes) { b.taken = s.takenBoxes.includes(b.id); b.obj.visible = !b.taken; }
  }

  const best = new THREE.Vector3(), glow = new THREE.Color();
  // night: 0 by day, 1 at full night.
  function update(dt, t, focus, night = 0) {
    // Fireflies wheel and blink round their branch, and make its bark glow faintly; gone once it is used.
    for (const sw of swarms) {
      const on = night > 0.3 && sw.userData.branch.visible;
      sw.visible = on;
      sw.userData.branch.userData.bark.emissive.copy(FIREFLY_GLOW).multiplyScalar(on ? 0.4 * night : 0);
      if (!on) continue;
      const pos = sw.geometry.attributes.position;
      for (const [phase, radius, height, speed, i] of sw.userData.seeds) {
        const a = phase + t * speed;
        pos.setXYZ(i, Math.cos(a) * radius * (1 + 0.3 * Math.sin(t * 0.7 + i)), height + Math.sin(t * 1.3 + i * 2) * 0.12, Math.sin(a) * radius);
      }
      pos.needsUpdate = true;
      sw.material.opacity = (0.7 + 0.3 * Math.sin(t * 3.1)) * night;
    }
    for (let i = torches.length - 1; i >= 0 && !remote; i--) {
      const tr = torches[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        disposeTorch(torches[i]);
        torches.splice(i, 1);
      }
    }
    // Flicker; the flame shrinks over the last half minute.
    // The two lights go to the torches nearest the player: those are the ones whose glow shows.
    let lit0 = null, lit1 = null;
    for (const tr of torches) {
      syncHand(tr);
      if (!tr.obj.parent) continue;
      const fade = Math.min(1, tr.life / 30);
      // A phase of its own: an index would shift, and the flicker jump, when another torch burns out.
      const flick = 0.85 + 0.1 * Math.sin(t * 17 + tr.phase * 3) + 0.08 * Math.sin(t * 31 + tr.phase);
      tr.obj.userData.flames.forEach((f, k) => {
        f.material.opacity = (0.6 + 0.4 * flick) * (0.4 + 0.6 * fade);
        f.scale.y = (k ? 0.22 : 0.34) * (0.8 + 0.25 * flick) * (0.5 + 0.5 * fade);
      });
      tr.power = 14 * flick * (0.3 + 0.7 * fade);
      tr.obj.userData.flames[0].getWorldPosition(tr.pos);
      tr.dist = tr.pos.distanceTo(focus);
      if (!lit0 || tr.dist < lit0.dist) { lit1 = lit0; lit0 = tr; } else if (!lit1 || tr.dist < lit1.dist) lit1 = tr;
    }
    lights.forEach((l, i) => {
      const tr = i ? lit1 : lit0;
      l.intensity = tr ? tr.power : 0;
      if (tr) l.position.copy(tr.pos);
    });
    // Shaders that light themselves (grass, fur) use the torch nearest the player.
    if (lit0) best.copy(lit0.pos); else best.set(0, -1000, 0);
    if (lit0) glow.copy(TORCH_COLOR).multiplyScalar(lit0.power * 0.055); else glow.setRGB(0, 0, 0);
    uniforms.uTorchPos.value.copy(best);
    uniforms.uTorchLight.value.copy(glow);
    setFurTorch(best, glow);
  }

  return {
    interact, light, canLight, takeBack, plant, hint, handHint, lightHint, takeBackHint, update, releaseActor, snapshot, applySnapshot, lit, addBranch, addMatchBox,
    holders: () => torches.filter((t) => t.where === 'hand').map((t) => t.holder),
    setRemote: (on) => { remote = on; },
    holding: (actor) => !!heldBy(actor),
    heldLife: (actor) => heldBy(actor)?.life ?? null,
    mountedLife: () => mounted()?.life ?? null,
    get boxTaken() { return boxes.some((b) => b.taken); },
  };
}
