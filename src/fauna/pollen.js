import * as THREE from 'three';
import { mulberry32 } from '../world/geography.js';

// Floating pollen/dust motes that wrap around the camera so they are always nearby.
export function createPollen(uniforms, { count = 540, box = 40 } = {}) {
  const rng = mulberry32(5);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) seeds[i] = rng();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uBox: { value: box },
      uPixelRatio: { value: Math.min(devicePixelRatio, 1.5) },
      uColor: { value: new THREE.Color('#ffe08a') },
      // 0 by day (pollen), 1 at night (fireflies: brighter, green-gold, slower blink).
      uGlow: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime, uBox, uPixelRatio, uGlow;
      uniform vec3 uCamPos;
      attribute vec4 aSeed;
      varying float vAlpha;
      void main() {
        float t = uTime;
        vec3 base = aSeed.xyz * uBox;
        vec3 drift = vec3(1.0, 0.0, 0.35) * t * (0.35 + aSeed.w * 0.4);
        drift += vec3(sin(t * 0.45 + aSeed.x * 40.0), sin(t * 0.3 + aSeed.y * 30.0) * 0.6, cos(t * 0.38 + aSeed.z * 50.0)) * 0.9;
        drift.y += t * 0.04;
        vec3 rel = mod(base + drift - uCamPos + uBox * 0.5, uBox) - uBox * 0.5;
        rel.y = rel.y * 0.15 + 1.5;
        vec3 world = uCamPos + rel;
        vec4 mv = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        gl_PointSize = min((0.02 + aSeed.w * 0.035) * uPixelRatio * 600.0 / max(dist, 0.1), 10.0);
        float twinkle = 0.55 + 0.45 * sin(t * (1.5 + aSeed.x * 2.0) + aSeed.w * 30.0);
        twinkle = mix(twinkle, pow(max(0.0, sin(t * (0.6 + aSeed.y) + aSeed.w * 30.0)), 6.0) * 3.0, uGlow);
        gl_PointSize *= 1.0 + uGlow * 0.8;
        vAlpha = twinkle * smoothstep(0.4, 2.0, dist) * (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, length(rel.xz)));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d);
        a = a * a;
        gl_FragColor = vec4(uColor * a * vAlpha * 0.6, 1.0);
      }
    `,
  });
  mat.uniforms.uTime = uniforms.uTime;
  mat.uniforms.uCamPos = uniforms.uCamPos;
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}
