import * as THREE from 'three';
import { vertexHeight, riverDistance, noise2, cloverAmount, rockyGround, aridGround, peakAmount, darkWoods, cragAmount, WORLD_SIZE, TERRAIN_SEG, RIVER_HALF_WIDTH, smoothstep } from './geography.js';

export function createTerrain() {
  const seg = TERRAIN_SEG;
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  // Vertices run row by row (z), then along x: the same grid groundHeight() reads.
  for (let i = 0; i < pos.count; i++) pos.setY(i, vertexHeight(i % (seg + 1), Math.floor(i / (seg + 1))));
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
  const sun = { value: new THREE.Vector2(0.6, 0.8) };
  mat.defines = { GROUND_DETAIL: '' };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundSun = sun;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundPos;')
      // The mesh sits at the origin, unrotated: its own coordinates are the world's.
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGroundPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${GROUND_DETAIL}`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  // sun: the key light's direction on the ground plane, for the grain's relief.
  mesh.userData.sun = sun.value;
  mesh.userData.setDetail = (on) => {
    if (on === ('GROUND_DETAIL' in mat.defines)) return;
    if (on) mat.defines.GROUND_DETAIL = '';
    else delete mat.defines.GROUND_DETAIL;
    mat.needsUpdate = true;
  };
  return mesh;
}

// The vertex colours only say what the ground is (grass, earth, stone): drawn alone they are flat
// washes. The grain is added per pixel from cheap noise: broad drier and lusher patches, a fine grain
// lit from the sun's side so it reads as relief, coarser and more contrasted on grey stony ground.
// The fine grain fades with distance, where it would only shimmer.
const GROUND_PARS = /* glsl */ `
  uniform vec2 uGroundSun;
  varying vec3 vGroundPos;
  float groundHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float groundNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(groundHash(i), groundHash(i + vec2(1.0, 0.0)), f.x), mix(groundHash(i + vec2(0.0, 1.0)), groundHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float groundGrain(vec2 p) { return groundNoise(p * 13.0) * 0.45 + groundNoise(p * 37.0 + 17.0) * 0.35 + groundNoise(p * 4.1 + 5.0) * 0.2; }
`;
const GROUND_DETAIL = /* glsl */ `
  #ifdef GROUND_DETAIL
  {
    vec2 gp = vGroundPos.xz;
    vec3 gc = diffuseColor.rgb;
    float gMax = max(gc.r, max(gc.g, gc.b)), gMin = min(gc.r, min(gc.g, gc.b));
    // Grey means stone or scree; near white is snow, left smooth.
    float stony = (1.0 - smoothstep(0.1, 0.28, (gMax - gMin) / max(gMax, 0.001))) * (1.0 - smoothstep(0.55, 0.8, gMin));
    gc *= mix(vec3(1.1, 1.03, 0.86), vec3(0.9, 1.0, 0.97), groundNoise(gp * 0.09));
    float gNear = 1.0 - smoothstep(8.0, 32.0, distance(vGroundPos, cameraPosition));
    // Past its fade the grain is not worked out at all: that is most of the screen.
    if (gNear > 0.0) {
      float g0 = groundGrain(gp), g1 = groundGrain(gp + uGroundSun * 0.025);
      gc *= 1.0 + gNear * ((g0 - 0.5) * mix(0.16, 0.4, stony) + (g1 - g0) * mix(0.9, 1.8, stony));
    }
    diffuseColor.rgb = gc;
  }
  #endif
`;
