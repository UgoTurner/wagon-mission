import * as THREE from 'three';
import { riverPath, riverWiden, heightAt, WATER_LEVEL, RIVER_HALF_WIDTH } from './geography.js';

// How deep the water is, sampled across the river at each row of its path: the shader reads it for the
// foam on the banks and to let the bed show through the shallows.
const DEPTH_ACROSS = 48, DEPTH_MAX = 1.5;

export function createRiver(uniforms, sunDir) {
  const positions = [], uvs = [], indices = [];
  const rows = riverPath.length;
  const depths = new Uint8Array(DEPTH_ACROSS * rows), along = [];
  riverPath.forEach((p, r) => {
    const half = RIVER_HALF_WIDTH + 2.5 + riverWiden(p.s);
    // Across the flow, in the order that keeps the triangles facing up.
    const nx = -p.tz, nz = p.tx;
    positions.push(p.x + nx * half, WATER_LEVEL, p.z + nz * half, p.x - nx * half, WATER_LEVEL, p.z - nz * half);
    uvs.push(0, p.s, 1, p.s);
    along.push((r + 0.5) / rows, (r + 0.5) / rows);
    for (let i = 0; i < DEPTH_ACROSS; i++) {
      // Texel centres run from one edge of the strip to the other, like uv.x.
      const k = 1 - 2 * ((i + 0.5) / DEPTH_ACROSS);
      const depth = WATER_LEVEL - heightAt(p.x + nx * half * k, p.z + nz * half * k);
      depths[r * DEPTH_ACROSS + i] = Math.round(THREE.MathUtils.clamp(depth / DEPTH_MAX, 0, 1) * 255);
    }
  });
  const depthMap = new THREE.DataTexture(depths, DEPTH_ACROSS, rows, THREE.RedFormat, THREE.UnsignedByteType);
  depthMap.magFilter = depthMap.minFilter = THREE.LinearFilter;
  // One byte a texel: rows are not padded to 4 bytes, whatever DEPTH_ACROSS is.
  depthMap.unpackAlignment = 1;
  depthMap.needsUpdate = true;
  for (let r = 0; r < rows - 1; r++) {
    const a = r * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uSun: { value: sunDir.clone().normalize() },
        uDeep: { value: new THREE.Color('#1d5a6b') },
        uShallow: { value: new THREE.Color('#4fa3a5') },
        uSky: { value: new THREE.Color('#a9d3f5') },
        uZenith: { value: new THREE.Color('#2f7fd8') },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      attribute float aAlong;
      varying vec2 vUv;
      varying vec2 vDepthUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vDepthUv = vec2(uv.x, aAlong);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform vec3 uSun, uDeep, uShallow, uSky, uZenith, uDayLight, uSpecColor;
      uniform sampler2D uDepth;
      varying vec2 vUv;
      varying vec2 vDepthUv;
      varying vec3 vWorld;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float waves(vec2 p) {
        float t = uTime;
        float n = vnoise(p * vec2(1.6, 0.7) + vec2(0.0, -t * 1.6)) * 0.5;
        n += vnoise(p * vec2(3.1, 1.4) + vec2(t * 0.2, -t * 2.4)) * 0.3;
        n += vnoise(p * vec2(7.0, 3.5) + vec2(-t * 0.3, -t * 3.5)) * 0.2;
        return n;
      }

      void main() {
        vec2 p = vec2(vUv.x * 4.0, vUv.y * 0.6);
        float e = 0.03;
        float h = waves(p);
        float hx = waves(p + vec2(e, 0.0)) - h;
        float hy = waves(p + vec2(0.0, e)) - h;
        // Calm the ripples with distance: sub-pixel normal detail turns into sparkle flicker.
        float far = 1.0 - smoothstep(25.0, 110.0, distance(cameraPosition, vWorld));
        vec3 n = normalize(vec3(-hx / e * 0.08 * far, 1.0, -hy / e * 0.08 * far));

        vec3 V = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
        // Metres of water over the bed: clear and pale in the shallows, deep green in the channel.
        float depth = texture2D(uDepth, vDepthUv).r * ${DEPTH_MAX.toFixed(1)};
        vec3 base = mix(uShallow, uDeep, smoothstep(0.15, 1.1, depth)) * uDayLight;
        // The sky it mirrors is bluer overhead than at the horizon.
        vec3 R = reflect(-V, n);
        vec3 col = mix(base, mix(uSky, uZenith, clamp(R.y * 1.4 - 0.2, 0.0, 1.0)), 0.25 + fres * 0.6);

        float spec = pow(max(dot(R, normalize(uSun)), 0.0), mix(40.0, 120.0, far)) * mix(0.3, 1.0, far);
        col += uSpecColor * spec * 2.5;

        float streak = far * smoothstep(0.7, 0.85, vnoise(vec2(vUv.x * 9.0, vUv.y * 0.35 - uTime * 1.8)));
        // Foam where the water thins out on the banks: a broken line that laps in and out.
        float lap = depth + (h - 0.5) * 0.2 + sin(uTime * 1.3 + vUv.y * 2.0) * 0.04;
        float foam = (1.0 - smoothstep(0.04, 0.3, lap)) * (0.5 + 0.5 * vnoise(vWorld.xz * 3.0 + vec2(uTime * 0.4, 0.0)));
        col = mix(col, vec3(0.92, 0.97, 1.0) * uDayLight, clamp(streak * 0.12 + foam * 0.8, 0.0, 1.0));

        float alpha = mix(0.3, 0.92, smoothstep(0.0, 0.8, depth)) + fres * 0.1 + foam * 0.5;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  mat.uniforms.uDepth = { value: depthMap };
  mat.uniforms.uTime = uniforms.uTime;
  mat.uniforms.uDayLight = uniforms.uDayLight;
  mat.uniforms.uSpecColor = { value: new THREE.Color(1, 0.97, 0.9) };
  return new THREE.Mesh(geo, mat);
}
