import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, mulberry32 } from './geography.js';

const POST_GAP = 2.4;
const RAILS = [0.38, 0.72, 1.06];

// Straight line from a.x/z to b.x/z; `near(x, z, r)` tells whether a point is within r of it.
export function fenceLine(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
  return {
    a, b, len,
    near: (x, z, r) => {
      const t = THREE.MathUtils.clamp(((x - a.x) * dx + (z - a.z) * dz) / (len * len), 0, 1);
      return Math.hypot(x - a.x - dx * t, z - a.z - dz * t) < r;
    },
  };
}

// A ranch fence of split rails between round posts, following the ground. Its colliders are a row of
// small circles, close enough together that nothing slips between them.
export function createFence(line) {
  const rng = mulberry32(2024);
  const { a, b, len } = line;
  const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
  const yaw = Math.atan2(-uz, ux);
  const n = Math.ceil(len / POST_GAP);
  const posts = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * len;
    const x = a.x + ux * t, z = a.z + uz * t;
    posts.push({ x, z, y: heightAt(x, z), tilt: (rng() - 0.5) * 0.06 });
  }
  const postParts = [], railParts = [];
  for (const p of posts) {
    // Driven deep enough to stand in the shallows at the river end.
    const g = new THREE.CylinderGeometry(0.075, 0.09, 1.95, 7);
    g.translate(0, 0.27, 0);
    g.rotateZ(p.tilt);
    g.rotateY(rng() * 6.28);
    g.translate(p.x, p.y, p.z);
    postParts.push(g);
  }
  for (let i = 0; i < n; i++) {
    const p = posts[i], q = posts[i + 1];
    for (const h of RAILS) {
      // Split rails: a little rough, sagging and overlapping at the posts.
      const r0 = new THREE.Vector3(p.x, p.y + h + (rng() - 0.5) * 0.04, p.z);
      const r1 = new THREE.Vector3(q.x, q.y + h + (rng() - 0.5) * 0.04, q.z);
      const length = r0.distanceTo(r1) + 0.3;
      const g = new THREE.BoxGeometry(length, 0.09, 0.055);
      g.rotateX((rng() - 0.5) * 0.3);
      g.rotateZ(Math.atan2(r1.y - r0.y, Math.hypot(r1.x - r0.x, r1.z - r0.z)));
      g.rotateY(yaw);
      // Nailed on the side of the posts.
      g.translate((r0.x + r1.x) / 2 - uz * 0.1, (r0.y + r1.y) / 2, (r0.z + r1.z) / 2 + ux * 0.1);
      railParts.push(g);
    }
  }
  const group = new THREE.Group();
  for (const [parts, color] of [[postParts, '#6e5238'], [railParts, '#8c6c4a']]) {
    const m = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(parts), new THREE.MeshStandardMaterial({ color, roughness: 0.95 }));
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  const colliders = [];
  for (let t = 0; t <= len; t += 0.5) colliders.push({ x: a.x + ux * t, z: a.z + uz * t, r: 0.2 });
  return { group, colliders };
}
