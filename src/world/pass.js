import * as THREE from 'three';
import { heightAt, passX, PASS, PASS_HALF, mulberry32 } from './geography.js';
import { rockGeometry } from './rocks.js';

// Where the wagon can get through the stony stretch: a winding lane kept clear of boulders.
export const passLane = (z) => passX(z) + 3 * Math.sin((z - PASS.rocksFrom) * 0.11);
const LANE_CLEAR = 2.2;

// The boulders of level 4's stony valley and the scree below the peaks. Own random stream, so the
// rest of the scenery keeps its layout.
export function createPassRocks() {
  const rng = mulberry32(4242);
  const group = new THREE.Group();
  const colliders = [];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  const geos = Array.from({ length: 6 }, (_, i) => rockGeometry(i * 23.1 + 5));

  // Instanced per shape: a few hundred rocks would otherwise be as many draw calls.
  const placed = geos.map(() => []);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const placeRock = (x, z, size, solid = true) => {
    s.set(size * (0.8 + rng() * 0.5), size * (0.6 + rng() * 0.5), size * (0.8 + rng() * 0.5));
    q.setFromAxisAngle(up, rng() * Math.PI * 2);
    p.set(x, heightAt(x, z) - size * 0.2, z);
    placed[Math.floor(rng() * geos.length)].push(m4.compose(p, q, s).clone());
    if (solid && size > 0.6) colliders.push({ x, z, r: size * 0.9 });
  };

  // Boulders across the valley floor, off the lane: the wagon has to wind between them.
  const big = [];
  for (let k = 0; k < 700 && big.length < 100; k++) {
    const z = PASS.rocksFrom - rng() * (PASS.rocksFrom - PASS.rocksTo);
    const x = passX(z) + (rng() - 0.5) * 2 * (PASS_HALF + 2);
    const size = 0.7 + rng() * 0.9;
    if (Math.abs(x - passLane(z)) < LANE_CLEAR + size || big.some((b) => Math.hypot(b.x - x, b.z - z) < b.size + size + 0.6)) continue;
    big.push({ x, z, size });
    placeRock(x, z, size);
  }
  // Loose stones everywhere, the lane included: too small to stop a wheel.
  for (let i = 0; i < 420; i++) {
    const z = PASS.rocksFrom + 4 - rng() * (PASS.rocksFrom - PASS.rocksTo + 10);
    const x = passX(z) + (rng() - 0.5) * 2 * (PASS_HALF + 3);
    const onLane = Math.abs(x - passLane(z)) < LANE_CLEAR;
    placeRock(x, z, onLane ? 0.12 + rng() * 0.15 : 0.15 + rng() * 0.4, false);
  }
  // Scree and fallen blocks up the valley sides, all the way to the col.
  for (let i = 0; i < 130; i++) {
    const z = -158 - rng() * (PASS.col - 10 + 158);
    const side = rng() < 0.5 ? -1 : 1;
    const x = passX(z) + side * (PASS_HALF + 2 + rng() * 14);
    placeRock(x, z, 0.8 + rng() * 2.4);
  }

  geos.forEach((geo, i) => {
    const mesh = new THREE.InstancedMesh(geo, mat, placed[i].length);
    placed[i].forEach((m, k) => mesh.setMatrixAt(k, m));
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });

  return { group, colliders };
}
