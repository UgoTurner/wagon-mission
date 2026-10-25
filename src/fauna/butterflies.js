import * as THREE from 'three';
import { heightAt, riverDistance, mulberry32, RIVER_HALF_WIDTH } from '../world/geography.js';

function wingTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  // Hinge on the left edge; forewing at the top of the canvas (= front of the butterfly).
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.ellipse(58, 44, 56, 34, -0.35, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.ellipse(42, 92, 40, 30, 0.35, 0, Math.PI * 2);
  g.fill();
  // Dark wing tips and a couple of eye spots; white areas take the species tint.
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = '#2a2420';
  g.beginPath();
  g.ellipse(108, 26, 24, 18, -0.35, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#3a302a';
  g.beginPath(); g.arc(70, 46, 7, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(52, 98, 5, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(0, 0, 10, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SPECIES = ['#fffaf0', '#f7e04e', '#f39a3a', '#86aef8', '#f5b6d6'];

export function createButterflies(uniforms, around, { count = 70 } = {}) {
  const rng = mulberry32(21);
  const wingGeo = new THREE.PlaneGeometry(1, 1);
  wingGeo.translate(0.5, 0, 0);
  wingGeo.rotateX(Math.PI / 2);
  // Unlit: the mirrored wing would otherwise show its dark back face.
  const wingMat = new THREE.MeshBasicMaterial({
    map: wingTexture(),
    side: THREE.DoubleSide,
    alphaTest: 0.5,
    alphaToCoverage: true,
    color: '#e8e8e8',
  });
  const bodyGeo = new THREE.CapsuleGeometry(0.1, 0.7, 4, 6);
  bodyGeo.rotateX(Math.PI / 2);
  const bodyMat = new THREE.MeshLambertMaterial({ color: '#2b2520' });

  const wings = new THREE.InstancedMesh(wingGeo, wingMat, count * 2);
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, count);
  wings.frustumCulled = bodies.frustumCulled = false;

  const flies = [];
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    let x, z;
    do {
      const r = i < count * 0.5 ? 6 + rng() * 40 : 20 + rng() * 120;
      const a = rng() * Math.PI * 2;
      x = around.x + Math.cos(a) * r;
      z = around.z + Math.sin(a) * r;
    } while (riverDistance(x, z) < RIVER_HALF_WIDTH + 2);
    const home = new THREE.Vector3(x, 0, z);
    flies.push({
      pos: new THREE.Vector3(x, heightAt(x, z) + 0.8, z),
      vel: new THREE.Vector3(),
      home,
      target: home.clone(),
      size: 0.08 + rng() * 0.04,
      resting: false,
      timer: rng() * 5,
      phase: rng() * 10,
      heading: rng() * Math.PI * 2,
      alt: 0.5 + rng() * 1.0,
      wing: 0,
    });
    col.set(SPECIES[Math.floor(rng() * SPECIES.length)]);
    wings.setColorAt(i * 2, col);
    wings.setColorAt(i * 2 + 1, col);
  }

  const dummy = new THREE.Object3D();
  const rot = new THREE.Matrix4(), mirror = new THREE.Matrix4().makeScale(-1, 1, 1), m = new THREE.Matrix4();
  const steer = new THREE.Vector3();

  const pickTarget = (f) => {
    const a = rng() * Math.PI * 2, r = rng() * 7;
    f.target.set(f.home.x + Math.cos(a) * r, 0, f.home.z + Math.sin(a) * r);
    f.alt = 0.4 + rng() * 1.3;
  };

  function update(dt, playerPos) {
    const t = uniforms.uTime.value;
    flies.forEach((f, i) => {
      f.timer -= dt;
      const ground = heightAt(f.pos.x, f.pos.z);
      const scared = f.pos.distanceToSquared(playerPos) < 4;

      if (f.resting) {
        // Perched on a flower, wings slowly opening and closing.
        f.wing = 0.25 + (Math.sin(t * 1.4 + f.phase) * 0.5 + 0.5) * 1.1;
        if (f.timer < 0 || scared) {
          f.resting = false;
          f.timer = 4 + rng() * 8;
          pickTarget(f);
          f.vel.y = 1.2;
        }
      } else {
        if (f.timer < 0) {
          if (rng() < 0.35 && !scared) {
            f.resting = true;
            f.timer = 3 + rng() * 6;
            f.vel.set(0, 0, 0);
          } else {
            f.timer = 2 + rng() * 5;
            pickTarget(f);
          }
        }
        // Erratic fluttering flight drifting towards a target.
        steer.set(f.target.x - f.pos.x, 0, f.target.z - f.pos.z);
        if (steer.lengthSq() < 0.5) pickTarget(f);
        steer.normalize().multiplyScalar(0.9);
        steer.x += Math.sin(t * 3.1 + f.phase) * 1.2;
        steer.z += Math.cos(t * 2.7 + f.phase * 1.3) * 1.2;
        steer.y = (ground + f.alt + Math.sin(t * 4 + f.phase) * 0.25 - f.pos.y) * 2;
        f.vel.lerp(steer, Math.min(1, dt * 3));
        f.pos.addScaledVector(f.vel, dt);
        f.heading = Math.atan2(f.vel.x, f.vel.z);
        f.wing = Math.sin(t * 22 + f.phase) * 1.1 + 0.2;
      }
      if (f.resting) f.pos.y = THREE.MathUtils.damp(f.pos.y, ground + 0.32, 6, dt);
      else f.pos.y = Math.max(f.pos.y, ground + 0.15);

      dummy.position.copy(f.pos);
      dummy.rotation.set(f.resting ? 0 : -0.25, f.heading, 0, 'YXZ');
      dummy.scale.setScalar(f.size);
      dummy.updateMatrix();
      bodies.setMatrixAt(i, dummy.matrix);
      rot.makeRotationZ(f.wing);
      wings.setMatrixAt(i * 2, m.multiplyMatrices(dummy.matrix, rot));
      wings.setMatrixAt(i * 2 + 1, m.multiplyMatrices(dummy.matrix, mirror).multiply(rot));
    });
    wings.instanceMatrix.needsUpdate = true;
    bodies.instanceMatrix.needsUpdate = true;
  }

  const group = new THREE.Group();
  group.add(wings, bodies);
  return { group, update };
}
