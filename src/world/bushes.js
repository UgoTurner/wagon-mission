import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, riverDistance, mulberry32, RIVER_HALF_WIDTH } from './geography.js';
import { leafMaterial, buildLeafMesh } from './trees.js';

// Small groups of round bushes; some carry tiny white or pink blossoms.
export function createBushes(uniforms, isBlocked, avoid) {
  const rng = mulberry32(314);
  const group = new THREE.Group();
  const colliders = [];
  const leaves = [];
  const blossoms = [];
  const proxies = [];

  const spots = [];
  for (let g = 0; g < 14 && spots.length < 34; g++) {
    let cx, cz, ok = false;
    for (let k = 0; k < 60 && !ok; k++) {
      cx = (rng() - 0.5) * 260;
      cz = (rng() - 0.5) * 260;
      ok = riverDistance(cx, cz) > RIVER_HALF_WIDTH + 3 && !isBlocked(cx, cz) && !avoid(cx, cz);
    }
    if (!ok) continue;
    const n = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const x = cx + (rng() - 0.5) * 5, z = cz + (rng() - 0.5) * 5;
      if (riverDistance(x, z) > RIVER_HALF_WIDTH + 2.5 && !isBlocked(x, z) && !avoid(x, z)) spots.push({ x, z, size: 0.75 + rng() * 0.6 });
    }
  }

  const dir = new THREE.Vector3();
  for (const b of spots) {
    const ground = heightAt(b.x, b.z);
    const flowering = rng() < 0.4 ? (rng() < 0.5 ? '#fff6f0' : '#f7b8d2') : null;
    // A few overlapping lobes make the silhouette less like a perfect ball.
    const lobes = 2 + Math.floor(rng() * 3);
    const lobeList = [];
    for (let l = 0; l < lobes; l++) {
      const a = rng() * Math.PI * 2, d = l === 0 ? 0 : b.size * (0.4 + rng() * 0.35);
      const r = b.size * (l === 0 ? 1 : 0.65 + rng() * 0.25);
      lobeList.push({ c: new THREE.Vector3(b.x + Math.cos(a) * d, ground + r * 0.75, b.z + Math.sin(a) * d), r });
    }
    for (const lobe of lobeList) {
      const n = Math.round(lobe.r * lobe.r * 34);
      for (let k = 0; k < n; k++) {
        dir.set(rng() - 0.5, rng() - 0.25, rng() - 0.5).normalize();
        const depth = 1 - Math.pow(rng(), 2) * 0.6;
        const p = lobe.c.clone().addScaledVector(dir, lobe.r * depth);
        if (p.y < ground + 0.08) p.y = ground + 0.08;
        const nrm = dir.clone().add(new THREE.Vector3(0, 0.4, 0)).normalize();
        leaves.push({
          p, n: nrm,
          shade: THREE.MathUtils.clamp(0.2 + depth * 0.35 + nrm.y * 0.35, 0, 1),
          s: 0.55 + rng() * 0.35, hue: rng(),
          rot: [0, 0, 0],
        });
        if (flowering && depth > 0.85 && dir.y > -0.1 && rng() < 0.18) blossoms.push({ p: p.clone().addScaledVector(dir, 0.08), color: flowering });
      }
      const g = new THREE.IcosahedronGeometry(lobe.r * 0.85, 1);
      g.translate(lobe.c.x, lobe.c.y, lobe.c.z);
      proxies.push(g);
    }
    colliders.push({ x: b.x, z: b.z, r: b.size * 0.9 });
  }

  group.add(buildLeafMesh(leaves, leafMaterial(uniforms), { light: '#dcefa8', dark: '#7f9c5c' }));

  // Invisible blobs that only cast the bushes' soft shadow.
  const proxy = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(proxies), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  proxy.castShadow = true;
  group.add(proxy);

  if (blossoms.length) {
    const geo = new THREE.IcosahedronGeometry(0.045, 0);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ emissive: '#3a3030' }), blossoms.length);
    const m = new THREE.Matrix4(), col = new THREE.Color();
    blossoms.forEach((bl, i) => {
      mesh.setMatrixAt(i, m.makeTranslation(bl.p.x, bl.p.y, bl.p.z));
      mesh.setColorAt(i, col.set(bl.color));
    });
    mesh.computeBoundingSphere();
    group.add(mesh);
  }

  return { group, colliders };
}
