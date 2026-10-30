import * as THREE from 'three';
import { groundHeight } from '../world/geography.js';

const REACH = 1.6;
const HONEY_HEAL = 40;
// Lying in the grass they are shown oversized, like the milk, so they can be spotted while exploring.
const SCALE = 2.6;

const grey = new THREE.MeshStandardMaterial({ color: '#8a8d93', roughness: 0.45, metalness: 0.7 });
const rubber = new THREE.MeshStandardMaterial({ color: '#1d1d20', roughness: 0.9 });
const glass = new THREE.MeshStandardMaterial({ color: '#e0991c', roughness: 0.25, transparent: true, opacity: 0.92, emissive: '#6a3a00', emissiveIntensity: 0.25 });
const lidMat = new THREE.MeshStandardMaterial({ color: '#b02e2a', roughness: 0.6 });
const nailGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.09, 5).rotateZ(Math.PI / 2);
const headGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.006, 6).rotateZ(Math.PI / 2);
const coilGeo = new THREE.TorusGeometry(0.075, 0.016, 6, 16).rotateX(Math.PI / 2);
const jarGeo = new THREE.CylinderGeometry(0.05, 0.055, 0.11, 12);
const lidGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.025, 12);

const MAKERS = {
  nails() {
    const g = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const n = new THREE.Mesh(nailGeo, grey);
      const head = new THREE.Mesh(headGeo, grey);
      head.position.x = 0.045;
      n.add(head);
      n.position.set((i % 3 - 1) * 0.02, 0.012 + Math.floor(i / 3) * 0.014, ((i * 7) % 5 - 2) * 0.012);
      n.rotation.y = i * 0.9;
      g.add(n);
    }
    return g;
  },
  strips() {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(coilGeo, rubber);
      c.position.y = 0.016 + i * 0.03;
      c.scale.setScalar(1 - i * 0.08);
      g.add(c);
    }
    return g;
  },
  honey() {
    const g = new THREE.Group();
    const jar = new THREE.Mesh(jarGeo, glass);
    jar.position.y = 0.055;
    const lid = new THREE.Mesh(lidGeo, lidMat);
    lid.position.y = 0.123;
    g.add(jar, lid);
    return g;
  },
};

const HINTS = {
  nails: 'E: pick up a handful of nails',
  strips: 'E: pick up a rubber strip',
  honey: 'E: eat the honey',
};

// Things to find around the map: nails and rubber strips go into the team bag, a honey jar is eaten on the
// spot. Every client builds the same list in the same order: the snapshot is just the ids taken. Only the
// host (or solo) takes them, through the shared E chain.
export function createPickups({ scene, bag, health, spots }) {
  const list = spots.map((s, id) => {
    const obj = MAKERS[s.kind]();
    obj.position.set(s.x, groundHeight(s.x, s.z), s.z);
    obj.rotation.y = id * 2.1;
    obj.scale.setScalar(SCALE);
    obj.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    scene.add(obj);
    return { id, kind: s.kind, x: s.x, z: s.z, obj, taken: false };
  });

  const nearest = (p) => {
    let best = null, bestD = REACH;
    for (const q of list) {
      const d = q.taken ? Infinity : Math.hypot(p.x - q.x, p.z - q.z);
      if (d < bestD) { best = q; bestD = d; }
    }
    return best;
  };

  function take(actor, p) {
    const q = nearest(p);
    if (!q) return false;
    q.taken = true;
    q.obj.visible = false;
    if (q.kind === 'honey') health.heal(actor, HONEY_HEAL);
    else bag.add(q.kind, 1);
    return true;
  }

  const hint = (actor, p) => HINTS[nearest(p)?.kind] ?? '';
  const snapshot = () => list.filter((q) => q.taken).map((q) => q.id);
  function applySnapshot(ids) {
    const taken = new Set(ids);
    for (const q of list) { q.taken = taken.has(q.id); q.obj.visible = !q.taken; }
  }

  return { take, hint, snapshot, applySnapshot, list };
}
