import * as THREE from 'three';
import { groundHeight, roughness, aridGround, rockyGround } from '../world/geography.js';

const COUNT = 56;
const LIFE = 1.6;

// Dust kicked up behind the rear wheels: thick on the bare earth and stones of the way north, a wisp of
// chaff on grass. Looks only, so every client makes its own from the wagon it sees.
export function createWagonDust(scene, uniforms) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(COUNT * 3), age = new Float32Array(COUNT).fill(1), size = new Float32Array(COUNT);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aAge', new THREE.BufferAttribute(age, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uDayLight: uniforms.uDayLight, uScale: { value: 400 } },
    vertexShader: /* glsl */ `
      attribute float aAge, aSize;
      uniform float uScale;
      varying float vAge;
      void main() {
        vAge = aAge;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (0.5 + aAge) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uDayLight;
      varying float vAge;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.2, 1.0, d)) * (1.0 - vAge) * smoothstep(0.0, 0.12, vAge) * 0.38;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(0.72, 0.63, 0.5) * uDayLight, a);
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  const vel = Array.from({ length: COUNT }, () => new THREE.Vector3());
  let next = 0, owed = 0;

  function update(dt, wagon) {
    mat.uniforms.uScale.value = innerHeight * uniforms.uPixelRatio.value * 0.55;
    const v = wagon.state.v, speed = Math.abs(v);
    if (speed > 0.4 && !wagon.falling) {
      const wheels = wagon.wheelPositions();
      const way = Math.sign(v), dirX = Math.sin(wagon.state.yaw) * way, dirZ = Math.cos(wagon.state.yaw) * way;
      for (let k = 0; k < 2; k++) {
        const w = wheels[k];
        const dusty = Math.max(aridGround(w.x, w.z), rockyGround(w.x, w.z), roughness(w.x, w.z), 0.12);
        owed += speed * dusty * 5 * dt;
        if (owed < 1) continue;
        owed -= 1;
        const i = next;
        next = (next + 1) % COUNT;
        pos[i * 3] = w.x + (Math.random() - 0.5) * 0.2;
        pos[i * 3 + 1] = groundHeight(w.x, w.z) + 0.08;
        pos[i * 3 + 2] = w.z + (Math.random() - 0.5) * 0.2;
        vel[i].set(-dirX * 0.5 + (Math.random() - 0.5) * 0.5, 0.35 + Math.random() * 0.4, -dirZ * 0.5 + (Math.random() - 0.5) * 0.5);
        age[i] = 0;
        size[i] = (0.5 + Math.random() * 0.5) * (0.6 + dusty * 0.6);
      }
    }
    let alive = false;
    for (let i = 0; i < COUNT; i++) {
      if (age[i] >= 1) continue;
      alive = true;
      age[i] = Math.min(1, age[i] + dt / LIFE);
      vel[i].multiplyScalar(Math.exp(-1.4 * dt));
      pos[i * 3] += vel[i].x * dt;
      pos[i * 3 + 1] += vel[i].y * dt;
      pos[i * 3 + 2] += vel[i].z * dt;
    }
    points.visible = alive;
    if (alive) geo.attributes.position.needsUpdate = geo.attributes.aAge.needsUpdate = geo.attributes.aSize.needsUpdate = true;
  }

  return { update };
}
