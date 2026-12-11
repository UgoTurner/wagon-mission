import * as THREE from 'three';
import { heightAt, riverDistance, noise2, cloverAmount, rockyGround, aridGround, peakAmount, darkWoods, cragAmount, WORLD_SIZE, TERRAIN_SEG, RIVER_HALF_WIDTH, smoothstep } from './geography.js';

export function createTerrain() {
  const seg = TERRAIN_SEG;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  // Normals first: the rock colour follows the steepness.
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const grassA = new THREE.Color('#5d9a2f');
  const grassB = new THREE.Color('#86b43f');
  const grassC = new THREE.Color('#4d8a2e');
  const dirt = new THREE.Color('#8a7350');
  const sand = new THREE.Color('#b9a57a');
  const bed = new THREE.Color('#5c5440');
  const hill = new THREE.Color('#6f9a45');
  const clover = new THREE.Color('#4a8f45');
  const stone = new THREE.Color('#8c877c');
  const scree = new THREE.Color('#6f6a62');
  const snow = new THREE.Color('#f2f5f8');
  const earth = new THREE.Color('#7d6146');
  const earthDark = new THREE.Color('#5c4835');
  const woodsFloor = new THREE.Color('#3d3a2c');
  const cliff = new THREE.Color('#7b7368');
  const cliffDark = new THREE.Color('#4f4942');
  const strata = new THREE.Color('#968a78');
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = pos.getY(i);

    const n = noise2(x * 0.05, z * 0.05) * 0.5 + 0.5;
    const n2 = noise2(x * 0.21 + 3, z * 0.21) * 0.5 + 0.5;
    c.copy(grassA).lerp(grassB, n).lerp(grassC, n2 * 0.5);
    c.lerp(hill, smoothstep(12, 35, y));
    c.lerp(clover, cloverAmount(x, z) * 0.75);
    // The way north: brown earth everywhere, patches of grey stone on the valley floor, bare rock up the
    // peaks, snow on their tops.
    const arid = aridGround(x, z);
    if (arid > 0) c.lerp(earth.clone().lerp(earthDark, n2), arid);
    const rock = rockyGround(x, z);
    if (rock > 0) {
      c.lerp(stone.clone().lerp(scree, n2), rock * smoothstep(0.25, 0.75, n * 0.7 + n2 * 0.5));
      c.lerp(snow, smoothstep(78, 96, y + n * 10) * smoothstep(0.3, 0.5, peakAmount(x, z)));
    }
    // Bare rock wherever the valley walls are steep, banded by strata, darker in the gullies.
    const crag = cragAmount(x, z) * smoothstep(0.9, 0.7, nrm.getY(i));
    if (crag > 0) {
      const band = smoothstep(0.55, 0.95, Math.sin(y * 1.7 + noise2(x * 0.05, z * 0.05) * 3) * 0.5 + 0.5);
      c.lerp(cliff.clone().lerp(cliffDark, n2 * 0.8).lerp(strata, band * 0.6), crag);
    }
    c.lerp(woodsFloor, darkWoods(x, z) * (0.75 + 0.25 * n2));

    const d = riverDistance(x, z);
    c.lerp(dirt, 1 - smoothstep(RIVER_HALF_WIDTH + 1.5, RIVER_HALF_WIDTH + 4, d + n2 * 1.5));
    c.lerp(sand, (1 - smoothstep(RIVER_HALF_WIDTH, RIVER_HALF_WIDTH + 2, d)) * 0.7);
    c.lerp(bed, 1 - smoothstep(-1.2, 0, y));

    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
