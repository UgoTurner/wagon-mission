import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './geography.js';

export const SKY_HORIZON = new THREE.Color('#d4e9f7');

export function createSky(sunDir, radius = 3000) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSun: { value: sunDir },
      uMoon: { value: new THREE.Vector3(0, -1, 0) },
      uNight: { value: 0 },
      uTime: { value: 0 },
      uZenith: { value: new THREE.Color('#2f7fd8') },
      uMid: { value: new THREE.Color('#79b6ee') },
      uHorizon: { value: SKY_HORIZON },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun, uMoon, uZenith, uMid, uHorizon;
      uniform float uNight, uTime;
      varying vec3 vDir;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.25, h));
        col = mix(col, uZenith, smoothstep(0.2, 0.9, h));
        float s = max(dot(d, uSun), 0.0);
        col += vec3(1.0, 0.9, 0.7) * (pow(s, 8.0) * 0.25 + pow(s, 64.0) * 0.5);
        col += vec3(1.0, 0.98, 0.9) * smoothstep(0.9993, 0.9996, s) * 4.0 * step(-0.02, uSun.y);
        // Night: a field of stars and a pale moon with a soft halo.
        if (uNight > 0.0) {
          vec3 cell = floor(d * 260.0);
          float star = step(0.9965, hash(cell)) * smoothstep(0.0, 0.15, d.y);
          star *= 0.6 + 0.4 * sin(hash(cell + 3.0) * 60.0 + d.x * 40.0);
          col += vec3(0.85, 0.9, 1.0) * star * uNight * 1.4;
          float m = max(dot(d, uMoon), 0.0);
          col += vec3(0.75, 0.82, 1.0) * (smoothstep(0.9990, 0.9994, m) * 2.2 + pow(m, 40.0) * 0.18) * uNight;
          // Aurora: slow folding curtains low in the north-east, green with violet tops.
          float az = atan(d.x, d.z);
          float fold = sin(az * 6.0 + sin(az * 2.3 + uTime * 0.15) * 2.0 + uTime * 0.08);
          float curtain = pow(0.5 + 0.5 * fold, 3.0) * (0.6 + 0.4 * sin(az * 23.0 - uTime * 0.6));
          float band = smoothstep(0.05, 0.18, d.y) * (1.0 - smoothstep(0.28, 0.6, d.y + 0.08 * fold));
          float side = smoothstep(-0.2, 0.6, cos(az - 0.6));
          vec3 aur = mix(vec3(0.15, 1.0, 0.55), vec3(0.65, 0.3, 1.0), smoothstep(0.15, 0.45, d.y));
          col += aur * curtain * band * side * uNight * 0.55;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}

function cloudGeometry(rng) {
  const parts = [];
  const puffs = 7 + Math.floor(rng() * 7);
  const len = 18 + rng() * 22;
  for (let i = 0; i < puffs; i++) {
    const t = i / (puffs - 1) - 0.5;
    const r = (5 + rng() * 5) * (1 - Math.abs(t) * 0.9);
    const g = new THREE.IcosahedronGeometry(r, 2);
    g.translate(t * len + (rng() - 0.5) * 4, r * 0.35 + rng() * 2, (rng() - 0.5) * 10);
    parts.push(g);
  }
  const geo = BufferGeometryUtils.mergeGeometries(parts);
  // Flatten the underside like a cumulus base.
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setY(i, p.getY(i) * 0.25);
  geo.scale(1, 0.75, 1);
  geo.computeVertexNormals();
  return geo;
}

export function createClouds() {
  const rng = mulberry32(99);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#dfe9f5', emissiveIntensity: 0.75, roughness: 1, fog: false });
  const clouds = [];
  for (let i = 0; i < 22; i++) {
    const m = new THREE.Mesh(cloudGeometry(rng), mat);
    const a = rng() * Math.PI * 2, r = 120 + rng() * 650;
    m.position.set(Math.cos(a) * r, 110 + rng() * 70, Math.sin(a) * r);
    m.rotation.y = (rng() - 0.5) * 0.6;
    m.scale.setScalar(0.8 + rng() * 1.2);
    m.userData.speed = 1.2 + rng() * 1.5;
    group.add(m);
    clouds.push(m);
  }
  group.userData.material = mat;
  group.userData.update = (dt) => {
    for (const c of clouds) {
      c.position.x += c.userData.speed * dt;
      c.position.z += c.userData.speed * dt * 0.3;
      if (c.position.x > 800) c.position.x = -800;
      if (c.position.z > 800) c.position.z = -800;
    }
  };
  return group;
}
