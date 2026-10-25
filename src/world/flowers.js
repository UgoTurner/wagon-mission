import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, rand, noise2 } from './geography.js';
import { randomSpot } from './rocks.js';

// Same wind field as the grass shader, applied in world space then brought back to instance space.
export function addWind(material, uniforms, strength = 2.0) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        {
          vec4 rootW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec2 windDir = normalize(vec2(1.0, 0.35));
          float gust = sin(dot(rootW.xz, windDir) * 0.08 - uTime * 1.1) * 0.5 + 0.5;
          gust *= 0.6 + 0.4 * sin(rootW.x * 0.03 + uTime * 0.37);
          float fl = sin(uTime * 4.0 + rootW.x * 1.7 + rootW.z * 1.1) * 0.12;
          float hh = max(position.y, 0.0);
          vec3 w = vec3(windDir.x, 0.0, windDir.y) * (0.12 + gust * 0.45 + fl) * hh * hh * ${strength.toFixed(2)};
          mat3 im = mat3(instanceMatrix);
          transformed += transpose(im) * w / dot(im[0], im[0]);
          // Thin stems alias into flicker far away: shrink them into the ground instead.
          transformed *= 1.0 - smoothstep(34.0, 50.0, distance(rootW.xz, cameraPosition.xz));
        }`
      );
  };
  // The shader text depends on strength, but the default cache key (onBeforeCompile's source) does not.
  material.customProgramCacheKey = () => `wind-${strength}`;
  return material;
}

const STEM_H = 0.19;
const CELL = 30;
const VIEW_DIST = 52;

function painted(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// Stem, petals and heart merged into one mesh so each flower is a single instance.
function flowerGeometry(t) {
  const parts = [];
  const stem = new THREE.CylinderGeometry(0.006, 0.01, STEM_H, 4, 2);
  stem.translate(0, STEM_H / 2, 0);
  parts.push(painted(stem, '#6aa83a'));
  for (let i = 0; i < t.n; i++) {
    const g = new THREE.CircleGeometry(1, 6);
    g.rotateX(-Math.PI / 2);
    g.scale(t.len, 1, t.w);
    g.translate(t.len * 0.9, 0, 0);
    g.rotateZ(t.tilt);
    g.rotateY((i / t.n) * Math.PI * 2);
    g.translate(0, STEM_H, 0);
    parts.push(painted(g, t.petals));
  }
  const center = new THREE.SphereGeometry(0.022, 6, 4);
  center.scale(1, 0.6, 1);
  center.translate(0, STEM_H + 0.008, 0);
  parts.push(painted(center, t.center));
  return BufferGeometryUtils.mergeGeometries(parts);
}

const TYPES = [
  { petals: '#fbfbf4', center: '#f2c21b', n: 10, len: 0.055, w: 0.018, tilt: 0.12, weight: 4 }, // daisy
  { petals: '#ffd21f', center: '#e9a80d', n: 5, len: 0.04, w: 0.03, tilt: 0.5, weight: 3 }, // buttercup
  { petals: '#e8352b', center: '#1b1410', n: 4, len: 0.06, w: 0.055, tilt: 0.55, weight: 1.5 }, // poppy
  { petals: '#5a7ee8', center: '#2b3576', n: 7, len: 0.04, w: 0.02, tilt: 0.3, weight: 1.5 }, // cornflower
  { petals: '#f3a6cf', center: '#e57fb4', n: 8, len: 0.035, w: 0.02, tilt: 0.7, weight: 1.5 }, // clover pink
];

// keep(x, z) in [0, 1] is the probability a flower is kept at that spot.
export function createFlowers(isBlocked, uniforms, perType = 1820, keep = () => 1) {
  const group = new THREE.Group();
  const mat = addWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), uniforms);

  // Flowers are bucketed into grid cells: off-screen cells are frustum culled, far ones hidden.
  const cells = new Map();
  const euler = new THREE.Euler(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  TYPES.forEach((t, ti) => {
    const count = Math.floor(perType * t.weight / 2);
    let placed = 0, guard = 0;
    while (placed < count && guard++ < count * 30) {
      const { x, z } = randomSpot(isBlocked, 7, 150);
      // Each species grows in its own patches.
      if (noise2(x * 0.025 + ti * 31.7, z * 0.025 - ti * 13.1) < 0.15 + rand() * 0.25) continue;
      if (rand() > keep(x, z)) { placed++; continue; }
      euler.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
      q.setFromEuler(euler);
      s.setScalar(1.1 + rand() * 0.6);
      p.set(x, heightAt(x, z) - 0.02, z);
      const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      if (!cells.has(key)) cells.set(key, TYPES.map(() => []));
      cells.get(key)[ti].push({ m: new THREE.Matrix4().compose(p, q, s), shade: 0.92 + rand() * 0.16 });
      placed++;
    }
  });

  const geos = TYPES.map(flowerGeometry);
  const meshes = [];
  const col = new THREE.Color();
  for (const [key, perTypeList] of cells) {
    const [cx, cz] = key.split(',').map(Number);
    const center = new THREE.Vector3((cx + 0.5) * CELL, 0, (cz + 0.5) * CELL);
    perTypeList.forEach((list, ti) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(geos[ti], mat, list.length);
      list.forEach((f, i) => {
        mesh.setMatrixAt(i, f.m);
        mesh.setColorAt(i, col.setScalar(f.shade));
      });
      mesh.computeBoundingSphere();
      mesh.userData.center = center;
      group.add(mesh);
      meshes.push(mesh);
    });
  }

  return {
    group,
    update(camPos) {
      for (const m of meshes) {
        const c = m.userData.center;
        m.visible = Math.hypot(c.x - camPos.x, c.z - camPos.z) < VIEW_DIST + CELL * 0.71;
      }
    },
  };
}
