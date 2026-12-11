import * as THREE from 'three';
import { heightAt, passX, trailX, cragAmount, inPlay, PASS, PASS_HALF, mulberry32 } from './geography.js';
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
    // On a slope it rests on the low side of its footprint, its uphill side bedded in the ground.
    const r = size * 0.7;
    const low = Math.min(heightAt(x, z), heightAt(x + r, z), heightAt(x - r, z), heightAt(x, z + r), heightAt(x, z - r));
    p.set(x, low - size * 0.2, z);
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
  // A few fallen blocks at the foot of the valley sides, all the way to the col: not up the steep walls,
  // where they would hang on the slope.
  for (let i = 0; i < 40; i++) {
    const z = -158 - rng() * (-158 - (PASS.col - 10));
    const side = rng() < 0.5 ? -1 : 1;
    const x = passX(z) + side * (PASS_HALF + 2 + rng() * 6);
    placeRock(x, z, 0.7 + rng() * 1.3);
  }

  // Crags jutting out of the steep valley walls, half buried in them. Drawn after the rest: the layout
  // above keeps its random numbers.
  for (let k = 0, n = 0; k < 600 && n < 110; k++) {
    const z = -165 - rng() * 100, side = rng() < 0.5 ? -1 : 1;
    const x = (z > -255 ? passX(z) : trailX(z)) + side * (PASS_HALF + 4 + rng() * 30);
    const steep = Math.hypot(heightAt(x + 1, z) - heightAt(x - 1, z), heightAt(x, z + 1) - heightAt(x, z - 1)) / 2;
    if (cragAmount(x, z) < 0.6 || steep < 0.7) continue;
    n++;
    placeRock(x, z, 1.4 + rng() * 2.2, inPlay(x, z));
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
