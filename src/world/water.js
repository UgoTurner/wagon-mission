import * as THREE from 'three';
import { riverPath, riverWiden, WATER_LEVEL, RIVER_HALF_WIDTH } from './geography.js';

export function createRiver(uniforms, sunDir) {
  const positions = [], uvs = [], indices = [];
  const rows = riverPath.length;
  for (const p of riverPath) {
    const half = RIVER_HALF_WIDTH + 2.5 + riverWiden(p.s);
    // Across the flow, in the order that keeps the triangles facing up.
    const nx = -p.tz, nz = p.tx;
    positions.push(p.x + nx * half, WATER_LEVEL, p.z + nz * half, p.x - nx * half, WATER_LEVEL, p.z - nz * half);
    uvs.push(0, p.s, 1, p.s);
  }
  for (let r = 0; r < rows - 1; r++) {
    const a = r * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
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
      },
    ]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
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
      uniform vec3 uSun, uDeep, uShallow, uSky, uDayLight, uSpecColor;
      varying vec2 vUv;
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
        float center = 1.0 - abs(vUv.x - 0.5) * 2.0;
        vec3 base = mix(uShallow, uDeep, smoothstep(0.1, 0.8, center)) * uDayLight;
        vec3 col = mix(base, uSky, 0.25 + fres * 0.6);

        vec3 R = reflect(-V, n);
        float spec = pow(max(dot(R, normalize(uSun)), 0.0), mix(40.0, 120.0, far)) * mix(0.3, 1.0, far);
        col += uSpecColor * spec * 2.5;

        float streak = far * smoothstep(0.7, 0.85, vnoise(vec2(vUv.x * 9.0, vUv.y * 0.35 - uTime * 1.8)));
        float edge = 1.0 - smoothstep(0.0, 0.25, center);
        col = mix(col, vec3(0.92, 0.97, 1.0) * uDayLight, streak * 0.12 + edge * smoothstep(0.5, 0.75, h) * 0.3);

        float alpha = mix(0.55, 0.92, smoothstep(0.0, 0.5, center)) + fres * 0.1;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  mat.uniforms.uTime = uniforms.uTime;
  mat.uniforms.uDayLight = uniforms.uDayLight;
  mat.uniforms.uSpecColor = { value: new THREE.Color(1, 0.97, 0.9) };
  return new THREE.Mesh(geo, mat);
}
