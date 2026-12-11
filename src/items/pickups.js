import * as THREE from 'three';
import { groundHeight } from '../world/geography.js';
import { MAX_HEALTH } from '../game/health.js';
import { MATERIALS } from '../game/catalog.js';
import { MATERIAL_MODELS } from './materialModels.js';

const REACH = 1.6;
const HONEY_HEAL = 40;
// Lying in the grass they are shown oversized, like the milk, so they can be spotted while exploring.
const SCALE = 2.6;

// Honey jar: clear amber glass over the honey, a gingham cloth tied on with twine, a paper label.
const glass = new THREE.MeshPhysicalMaterial({ color: '#ffc560', roughness: 0.05, transparent: true, opacity: 0.22, clearcoat: 1, depthWrite: false });
const honeyMat = new THREE.MeshStandardMaterial({ color: '#c96a00', roughness: 0.15, emissive: '#8a4200', emissiveIntensity: 0.45 });
const twineMat = new THREE.MeshStandardMaterial({ color: '#d9c393', roughness: 1 });
const labelMat = new THREE.MeshStandardMaterial({ color: '#f3e6c4', roughness: 0.9, side: THREE.DoubleSide });
// A 4x4 red and white check, built from data so it needs no canvas (the tests run without a DOM).
const gingham = new THREE.DataTexture(new Uint8Array(Array.from({ length: 16 }, (_, i) => {
  const a = i % 2, b = Math.floor(i / 4) % 2;
  return a && b ? [178, 34, 34, 255] : a || b ? [222, 128, 120, 255] : [250, 244, 236, 255];
}).flat()), 4, 4);
gingham.magFilter = THREE.NearestFilter;
gingham.wrapS = gingham.wrapT = THREE.RepeatWrapping;
gingham.repeat.set(3, 3);
gingham.colorSpace = THREE.SRGBColorSpace;
gingham.needsUpdate = true;
const clothMat = new THREE.MeshStandardMaterial({ map: gingham, roughness: 0.95, side: THREE.DoubleSide });
// A soft dot, built from data like the gingham: the pulsing glint over the materials that ask for one.
const glintTexture = (() => {
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
      data.set([255, 255, 255, Math.round(Math.max(0, 1 - d) ** 2 * 255)], (y * n + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.needsUpdate = true;
  return tex;
})();
// Pot-bellied jar profile (radius, height), and the honey filling it to just under the shoulder.
const jarProfile = [[0, 0], [0.045, 0], [0.056, 0.02], [0.06, 0.055], [0.055, 0.09], [0.043, 0.105], [0.043, 0.12], [0.047, 0.123], [0.047, 0.128]];
const jarGeo = new THREE.LatheGeometry(jarProfile.map(([r, y]) => new THREE.Vector2(r, y)), 20);
const fillGeo = new THREE.LatheGeometry([[0, 0.004], [0.043, 0.004], [0.053, 0.022], [0.056, 0.055], [0.051, 0.088], [0, 0.088]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
// The cloth: flat over the mouth, then hanging in a flared skirt below the twine.
const clothGeo = new THREE.LatheGeometry([[0, 0.136], [0.05, 0.132], [0.054, 0.118], [0.07, 0.096]].map(([r, y]) => new THREE.Vector2(r, y)), 20);
const twineGeo = new THREE.TorusGeometry(0.0455, 0.0035, 5, 20).rotateX(Math.PI / 2);
const labelGeo = new THREE.CylinderGeometry(0.0605, 0.0605, 0.03, 20, 1, true, -0.9, 1.8);
const dripGeo = new THREE.CapsuleGeometry(0.006, 0.02, 3, 6);

const MAKERS = {
  ...MATERIAL_MODELS,
  honey() {
    const g = new THREE.Group();
    const fill = new THREE.Mesh(fillGeo, honeyMat);
    const jar = new THREE.Mesh(jarGeo, glass);
    // Drawn after the honey so the glass tints it instead of hiding it.
    jar.renderOrder = 1;
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    const twine = new THREE.Mesh(twineGeo, twineMat);
    twine.position.y = 0.114;
    const label = new THREE.Mesh(labelGeo, labelMat);
    label.position.y = 0.05;
    // A run of honey down the side, from under the cloth.
    const drip = new THREE.Mesh(dripGeo, honeyMat);
    drip.position.set(0.058, 0.074, 0.012);
    drip.rotation.z = -0.12;
    g.add(fill, jar, cloth, twine, label, drip);
    return g;
  },
};

const HINTS = {
  ...Object.fromEntries(Object.entries(MATERIALS).map(([kind, m]) => [kind, `E: ${m.hint} (stored in the wagon, for the workshop)`])),
  honey: 'E: eat the honey',
};

// Things to find around the map: the wagon materials go straight into the wagon's store, a honey jar is eaten on the
// spot. Every client builds the same list in the same order: the snapshot is just the ids taken. Only the
// host (or solo) takes them, through the shared E chain.
export function createPickups({ scene, store, health, spots }) {
  const list = spots.map((s, id) => {
    const obj = MAKERS[s.kind]();
    obj.position.set(s.x, groundHeight(s.x, s.z), s.z);
    obj.rotation.y = id * 2.1;
    obj.scale.setScalar(SCALE);
    obj.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    scene.add(obj);
    let glint = null;
    if (MATERIALS[s.kind]?.glint) {
      glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTexture, color: '#fff2c4', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      glint.position.set(s.x, obj.position.y + 0.35, s.z);
      scene.add(glint);
    }
    return { id, kind: s.kind, level: s.level, x: s.x, z: s.z, obj, glint, taken: false };
  });

  // The glints pulse, each out of step with the others, so a find catches the eye from afar.
  let time = 0;
  function update(dt) {
    time += dt;
    for (const q of list) {
      if (!q.glint) continue;
      q.glint.visible = !q.taken;
      const k = 0.5 + 0.5 * Math.sin(time * 3 + q.id * 1.7);
      q.glint.material.opacity = 0.35 + 0.65 * k;
      q.glint.scale.setScalar(0.45 + 0.35 * k);
    }
  }

  // Honey is only eaten when it does some good: at full health it stays for later.
  const full = (actor) => health.get(actor) >= MAX_HEALTH;
  const nearest = (p, skipHoney = false) => {
    let best = null, bestD = REACH;
    for (const q of list) {
      const d = q.taken || (skipHoney && q.kind === 'honey') ? Infinity : Math.hypot(p.x - q.x, p.z - q.z);
      if (d < bestD) { best = q; bestD = d; }
    }
    return best;
  };

  function take(actor, p) {
    const q = nearest(p, full(actor));
    if (!q) return false;
    q.taken = true;
    q.obj.visible = false;
    if (q.glint) q.glint.visible = false;
    if (q.kind === 'honey') health.heal(actor, HONEY_HEAL);
    else store.add(q.kind, 1);
    return true;
  }

  function hint(actor, p) {
    const q = nearest(p, full(actor));
    if (q) return HINTS[q.kind];
    return nearest(p)?.kind === 'honey' ? 'A jar of honey: you’re not hungry, save it for later' : '';
  }
  const snapshot = () => list.filter((q) => q.taken).map((q) => q.id);
  function applySnapshot(ids) {
    const taken = new Set(ids);
    for (const q of list) { q.taken = taken.has(q.id); q.obj.visible = !q.taken; if (q.glint) q.glint.visible = !q.taken; }
  }

  // Wagon materials still lying on the levels up to `level`, as { kind: count }: every one is needed.
  function leftBehind(level) {
    const left = {};
    for (const q of list) if (!q.taken && MATERIALS[q.kind] && q.level <= level) left[q.kind] = (left[q.kind] ?? 0) + 1;
    return left;
  }

  return { take, hint, update, snapshot, applySnapshot, leftBehind, list };
}
