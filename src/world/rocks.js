import * as THREE from 'three';
import { heightAt, riverDistance, riverPath, riverWiden, rand, noise2, RIVER_HALF_WIDTH } from './geography.js';

export function rockGeometry(seed, detail = 2) {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  const colors = new Float32Array(p.count * 3);
  const grey = new THREE.Color(), moss = new THREE.Color('#6d8a3a');
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise2(v.x * 1.3 + seed, v.y * 1.3 + v.z * 0.7) * 0.22 + noise2(v.z * 3 + seed, v.x * 3) * 0.07;
    v.multiplyScalar(1 + n);
    v.y *= 0.65;
    p.setXYZ(i, v.x, v.y, v.z);
    const g = 0.42 + noise2(v.x * 2 + seed, v.z * 2) * 0.08 + (seed % 3) * 0.03;
    grey.setRGB(g, g * 0.98, g * 0.93, THREE.SRGBColorSpace);
    grey.lerp(moss, Math.max(0, v.y - 0.25) * 0.9);
    colors.set([grey.r, grey.g, grey.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function randomSpot(isBlocked, minRiver = RIVER_HALF_WIDTH + 3, radius = 150) {
  for (let k = 0; k < 200; k++) {
    const x = (rand() - 0.5) * 2 * radius, z = (rand() - 0.5) * 2 * radius;
    if (riverDistance(x, z) < minRiver || isBlocked(x, z)) continue;
    return { x, z };
  }
  return { x: 0, z: 0 };
}

export function createRocks(isBlocked) {
  const group = new THREE.Group();
  const colliders = [];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  const geos = Array.from({ length: 6 }, (_, i) => rockGeometry(i * 17.3));

  const placeRock = (x, z, size) => {
    const m = new THREE.Mesh(geos[Math.floor(rand() * geos.length)], mat);
    m.scale.set(size * (0.8 + rand() * 0.5), size * (0.7 + rand() * 0.6), size * (0.8 + rand() * 0.5));
    m.rotation.y = rand() * Math.PI * 2;
    m.position.set(x, heightAt(x, z) - size * 0.15, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    if (size > 0.6) colliders.push({ x, z, r: size * 0.9 });
  };

  for (let i = 0; i < 26; i++) {
    const { x, z } = randomSpot(isBlocked);
    placeRock(x, z, 0.8 + rand() * 1.8);
    const cluster = Math.floor(rand() * 4);
    for (let c = 0; c < cluster; c++) {
      const a = rand() * Math.PI * 2, r = 1.5 + rand() * 2;
      placeRock(x + Math.cos(a) * r, z + Math.sin(a) * r, 0.3 + rand() * 0.6);
    }
  }
  // Rounded stones along the river banks.
  for (let i = 0; i < 70; i++) {
    const r = riverPath[Math.floor(rand() * riverPath.length)];
    const side = rand() < 0.5 ? -1 : 1;
    const off = side * (RIVER_HALF_WIDTH + riverWiden(r.s) + 0.5 + rand() * 3);
    const x = r.x - r.tz * off, z = r.z + r.tx * off;
    const size = 0.25 + rand() * 0.6;
    if (!isBlocked(x, z)) placeRock(x, z, size);
  }

  const pebbleGeo = rockGeometry(3.3, 1);
  const count = 2500;
  const pebbleMat = mat.clone();
  // Tiny pebbles shimmer at distance; fade them out by shrinking.
  pebbleMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 pebbleW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      transformed *= 1.0 - smoothstep(35.0, 50.0, distance(pebbleW.xz, cameraPosition.xz));`
    );
  };
  const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), pos = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    let x, z;
    if (i < count * 0.4) {
      const r = riverPath[Math.floor(rand() * riverPath.length)];
      const off = (rand() - 0.5) * 2 * (RIVER_HALF_WIDTH + riverWiden(r.s) + 3);
      x = r.x - r.tz * off;
      z = r.z + r.tx * off;
    } else {
      ({ x, z } = randomSpot(isBlocked, RIVER_HALF_WIDTH + 2, 160));
    }
    const sz = 0.05 + rand() * 0.14;
    s.set(sz * (0.8 + rand() * 0.6), sz, sz * (0.8 + rand() * 0.6));
    q.setFromEuler(new THREE.Euler(0, rand() * Math.PI * 2, 0));
    pos.set(x, heightAt(x, z) + sz * 0.2, z);
    pebbles.setMatrixAt(i, m4.compose(pos, q, s));
  }
  pebbles.receiveShadow = true;
  group.add(pebbles);

  return { group, colliders };
}
