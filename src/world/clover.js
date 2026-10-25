import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, cloverAmount, mulberry32 } from './geography.js';
import { addWind } from './flowers.js';

const CELL = 24;
const VIEW_DIST = 42;

function painted(geo, color) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

// A little tuft of three-leaf clovers: each leaf is three round leaflets around a point.
function cloverTuft(rng) {
  const parts = [];
  const leaves = 3 + Math.floor(rng() * 2);
  for (let l = 0; l < leaves; l++) {
    const ox = (rng() - 0.5) * 0.18, oz = (rng() - 0.5) * 0.18, h = 0.04 + rng() * 0.05;
    const turn = rng() * Math.PI * 2;
    const tone = ['#6cb84f', '#5fae47', '#7cc45a'][Math.floor(rng() * 3)];
    for (let k = 0; k < 3; k++) {
      const g = new THREE.CircleGeometry(0.034, 6);
      g.rotateX(-Math.PI / 2);
      g.translate(0.031, 0, 0);
      g.rotateZ(0.25);
      g.rotateY(turn + (k / 3) * Math.PI * 2);
      g.translate(ox, h, oz);
      parts.push(painted(g, tone));
    }
  }
  return BufferGeometryUtils.mergeGeometries(parts);
}

function cloverFlower(color) {
  const stem = new THREE.CylinderGeometry(0.004, 0.005, 0.14, 3, 1);
  stem.translate(0, 0.07, 0);
  const head = new THREE.IcosahedronGeometry(0.022, 1);
  head.scale(1, 1.1, 1);
  head.translate(0, 0.15, 0);
  // Icosahedrons are non-indexed; the stem must match to be merged.
  return BufferGeometryUtils.mergeGeometries([painted(stem.toNonIndexed(), '#5aa544'), painted(head, color)]);
}

export function createClover(uniforms, isBlocked) {
  const rng = mulberry32(77);
  const kinds = [cloverTuft(rng), cloverTuft(rng), cloverFlower('#f8f4ee'), cloverFlower('#efb3cf')];
  const mat = addWind(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), uniforms, 1.0);

  const cells = new Map();
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const step = 0.38;
  for (let x = -150; x < 150; x += step) {
    for (let z = -150; z < 150; z += step) {
      const jx = x + rng() * step, jz = z + rng() * step;
      const amount = cloverAmount(jx, jz);
      if (amount <= 0 || rng() > amount * 0.9 || isBlocked(jx, jz)) continue;
      const kind = rng() < 0.06 ? 2 + Math.floor(rng() * 2) : Math.floor(rng() * 2);
      q.setFromAxisAngle(up, rng() * Math.PI * 2);
      s.setScalar(0.8 + rng() * 0.5);
      p.set(jx, heightAt(jx, jz) - 0.01, jz);
      const key = `${Math.floor(jx / CELL)},${Math.floor(jz / CELL)}`;
      if (!cells.has(key)) cells.set(key, kinds.map(() => []));
      cells.get(key)[kind].push(new THREE.Matrix4().compose(p, q, s));
    }
  }

  const group = new THREE.Group();
  const meshes = [];
  for (const [key, lists] of cells) {
    const [cx, cz] = key.split(',').map(Number);
    lists.forEach((list, k) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(kinds[k], mat, list.length);
      list.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.computeBoundingSphere();
      mesh.receiveShadow = true;
      mesh.userData.center = new THREE.Vector2((cx + 0.5) * CELL, (cz + 0.5) * CELL);
      group.add(mesh);
      meshes.push(mesh);
    });
  }

  return {
    group,
    update(camPos) {
      for (const m of meshes) {
        const c = m.userData.center;
        m.visible = Math.hypot(c.x - camPos.x, c.y - camPos.z) < VIEW_DIST + CELL * 0.71;
      }
    },
  };
}
