import * as THREE from 'three';
import { WIND } from '../core/glsl.js';
import { heightAt, riverDistance, noise2, WORLD_SIZE, RIVER_HALF_WIDTH, smoothstep, mulberry32 } from './geography.js';

const MAP_RES = 384;

// Height + grass mask baked into a texture so the grass patch can follow the camera on the GPU.
// density(x, z) in [0, 1] is the fraction of grass tufts kept at that spot.
// Without OES_texture_float_linear a linearly filtered float texture samples as black: the grass
// shader then filters by hand from nearest texels instead.
export function createGroundMap(isBlocked, density = () => 1, { floatLinear = true } = {}) {
  const data = new Float32Array(MAP_RES * MAP_RES * 4);
  for (let j = 0; j < MAP_RES; j++) {
    for (let i = 0; i < MAP_RES; i++) {
      const x = (i / (MAP_RES - 1) - 0.5) * WORLD_SIZE;
      const z = (j / (MAP_RES - 1) - 0.5) * WORLD_SIZE;
      const y = heightAt(x, z);
      const d = riverDistance(x, z);
      let mask = smoothstep(RIVER_HALF_WIDTH + 1.5, RIVER_HALF_WIDTH + 3.5, d);
      if (isBlocked(x, z)) mask = 0;
      const tall = 0.6 + 0.8 * (noise2(x * 0.03 + 11, z * 0.03) * 0.5 + 0.5);
      const k = (j * MAP_RES + i) * 4;
      data[k] = y; data[k + 1] = mask; data[k + 2] = tall; data[k + 3] = density(x, z);
    }
  }
  const tex = new THREE.DataTexture(data, MAP_RES, MAP_RES, THREE.RGBAFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = floatLinear ? THREE.LinearFilter : THREE.NearestFilter;
  tex.userData.manualFilter = !floatLinear;
  tex.needsUpdate = true;
  return tex;
}

function bladeTuft(rng) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const blades = 3;
  const segs = 2;
  for (let b = 0; b < blades; b++) {
    const angle = (b / blades) * Math.PI * 2 + rng() * 0.8;
    const ox = (rng() - 0.5) * 0.25, oz = (rng() - 0.5) * 0.25;
    const lean = 0.15 + rng() * 0.25;
    const h = 0.7 + rng() * 0.5;
    const w = 0.045 + rng() * 0.02;
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const base = positions.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const y = t * h;
      const forward = lean * t * t;
      const width = w * (1 - t * 0.85);
      if (s < segs) {
        for (const side of [-1, 1]) {
          const lx = side * width, lz = forward;
          positions.push(ox + lx * ca - lz * sa, y, oz + lx * sa + lz * ca);
          uvs.push(side < 0 ? 0 : 1, t);
        }
      } else {
        positions.push(ox - forward * sa, y, oz + forward * ca);
        uvs.push(0.5, 1);
      }
    }
    for (let s = 0; s < segs - 1; s++) {
      const a = base + s * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const a = base + (segs - 1) * 2;
    indices.push(a, a + 1, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

// Two tiers share this: a dense near patch and a sparser far ring (fadeIn hides it close to the camera).
export function createGrass(groundMap, uniforms, { count, patchSize, fadeIn = [0, 0], fadeOut, seed = 7, widen = 0.04 }) {
  const rng = mulberry32(seed);
  const tuft = bladeTuft(rng);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = tuft.index;
  geo.setAttribute('position', tuft.attributes.position);
  geo.setAttribute('uv', tuft.attributes.uv);

  const offsets = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    offsets[i * 4] = (rng() - 0.5) * patchSize;
    offsets[i * 4 + 1] = (rng() - 0.5) * patchSize;
    offsets[i * 4 + 2] = rng() * Math.PI * 2;
    offsets[i * 4 + 3] = rng();
  }
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 4));
  geo.instanceCount = count;

  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    fog: true,
    defines: groundMap.userData.manualFilter ? { GROUND_MANUAL_FILTER: '' } : {},
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uGround: { value: groundMap },
        uWorld: { value: WORLD_SIZE },
        uMapRes: { value: MAP_RES },
        uPatch: { value: patchSize },
        uFade: { value: new THREE.Vector4(fadeIn[0], fadeIn[1], fadeOut[0], fadeOut[1]) },
        uWiden: { value: widen },
        uBase: { value: new THREE.Color('#3b6a1c') },
        uTip: { value: new THREE.Color('#a6cf5a') },
        uDry: { value: new THREE.Color('#c9c86a') },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      uniform sampler2D uGround;
      uniform float uWorld, uMapRes, uPatch, uTime, uWiden;
      uniform vec4 uFade;
      uniform vec3 uCamPos, uPlayer, uWagon;
      varying float vGust;
      ${WIND}
      attribute vec4 aOffset;
      varying float vH;
      varying float vVar;
      varying float vDry;
      varying vec3 vWorld;

      vec4 ground(vec2 xz) {
        vec2 uv = (xz / uWorld + 0.5) * (uMapRes - 1.0) / uMapRes + 0.5 / uMapRes;
        #ifdef GROUND_MANUAL_FILTER
          vec2 st = uv * uMapRes - 0.5, f = fract(st), t = vec2(1.0 / uMapRes, 0.0);
          vec2 b = (floor(st) + 0.5) / uMapRes;
          return mix(mix(texture2D(uGround, b), texture2D(uGround, b + t.xy), f.x),
                     mix(texture2D(uGround, b + t.yx), texture2D(uGround, b + t.xx), f.x), f.y);
        #else
          return texture2D(uGround, uv);
        #endif
      }

      void main() {
        vec2 rel = mod(aOffset.xy - uCamPos.xz + uPatch * 0.5, uPatch) - uPatch * 0.5;
        vec2 rootXZ = uCamPos.xz + rel;
        vec4 g = ground(rootXZ);
        float dist = length(rel);
        float fade = smoothstep(uFade.x, uFade.y, dist) * (1.0 - smoothstep(uFade.z, uFade.w, dist));
        // Thin out tufts where the density map is low (hash independent from the height variation).
        float keep = step(fract(aOffset.w * 91.7 + aOffset.z * 3.1), g.a);
        float scale = g.g * fade * g.b * keep * (0.22 + 0.24 * aOffset.w);

        float c = cos(aOffset.z), s = sin(aOffset.z);
        vec3 p = position * scale;
        // Widen distant blades so they stay at least about a pixel wide instead of shimmering.
        p.xz *= 1.0 + dist * uWiden;
        p.xz = mat2(c, -s, s, c) * p.xz;
        float h = uv.y;

        vec2 windDir = WIND_DIR;
        float gust = windGust(rootXZ, uTime);
        vGust = gust;
        float flutter = sin(uTime * 5.0 + rootXZ.x * 1.9 + rootXZ.y * 1.3 + aOffset.w * 6.0) * 0.08;
        float bend = (0.15 + gust * 0.55 + flutter) * h * h * scale;
        p.xz += windDir * bend;
        p.y -= bend * bend * 0.4;

        vec2 away = rootXZ - uPlayer.xz;
        float pd = length(away);
        float push = (1.0 - smoothstep(0.2, 1.3, pd)) * h * h * scale;
        p.xz += (away / max(pd, 0.001)) * push * 0.8;
        p.y -= push * 0.4;

        // The wagon lays the grass flat under it.
        vec2 off = rootXZ - uWagon.xz;
        float wd = length(off);
        float press = (1.0 - smoothstep(0.7, 1.8, wd)) * h * h * scale;
        p.xz += (off / max(wd, 0.001)) * press * 0.9;
        p.y -= press * 0.55;

        vec3 world = vec3(rootXZ.x, g.r, rootXZ.y) + p;
        vWorld = world;
        vH = h;
        vVar = fract(aOffset.w * 13.7);
        vDry = gust * 0.25 + smoothstep(0.6, 1.0, fract(aOffset.w * 7.3)) * 0.35;
        vec4 mvPosition = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform vec3 uBase, uTip, uDry, uDayLight, uTorchPos, uTorchLight;
      varying float vH;
      varying float vVar;
      varying float vDry;
      varying float vGust;
      varying vec3 vWorld;
      void main() {
        vec3 tip = mix(uTip, uDry, vDry * 0.5);
        // A gust shows as a paler wave: the blades lean over and catch the sky.
        tip *= 0.82 + vVar * 0.3 + vGust * 0.12;
        vec3 col = mix(uBase, tip, smoothstep(0.0, 1.0, vH));
        // Torchlight: warm pool of light around the nearest torch.
        float td = distance(vWorld, uTorchPos);
        float fall = (1.0 - smoothstep(4.0, 13.0, td)) / (1.0 + td * td * 0.08);
        col *= 0.95 * (uDayLight + uTorchLight * fall);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  mat.uniforms.uTime = uniforms.uTime;
  mat.uniforms.uCamPos = uniforms.uCamPos;
  mat.uniforms.uPlayer = uniforms.uPlayer;
  mat.uniforms.uWagon = uniforms.uWagon;
  mat.uniforms.uDayLight = uniforms.uDayLight;
  mat.uniforms.uTorchPos = uniforms.uTorchPos;
  mat.uniforms.uTorchLight = uniforms.uTorchLight;

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}
