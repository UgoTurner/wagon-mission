import * as THREE from 'three';
import { riverAt, riverAlong, riverWiden, mulberry32, WATER_LEVEL, RIVER_HALF_WIDTH } from '../world/geography.js';

const rng = mulberry32(808);

function createTrout() {
  const fish = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 14, 10),
    new THREE.MeshStandardMaterial({ color: '#9aa88a', metalness: 0.55, roughness: 0.3 })
  );
  body.scale.set(0.8, 1, 3.4);
  const belly = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 12, 8),
    new THREE.MeshStandardMaterial({ color: '#f1e3d0', metalness: 0.4, roughness: 0.35 })
  );
  belly.scale.set(0.75, 0.8, 3.0);
  belly.position.y = -0.012;
  // Pinkish lateral stripe of a rainbow trout.
  const stripe = new THREE.Mesh(
    new THREE.SphereGeometry(0.061, 12, 8),
    new THREE.MeshStandardMaterial({ color: '#d48a8a', metalness: 0.4, roughness: 0.35, transparent: true, opacity: 0.55 })
  );
  stripe.scale.set(0.82, 0.35, 3.1);
  fish.add(body, belly, stripe);

  const finMat = new THREE.MeshStandardMaterial({ color: '#7d8b6e', side: THREE.DoubleSide, roughness: 0.6 });
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(-0.07, -0.12);
  tailShape.quadraticCurveTo(0, -0.08, 0.07, -0.12);
  tailShape.lineTo(0, 0);
  const tailGeo = new THREE.ShapeGeometry(tailShape);
  // Point the fin backwards (-z), then stand it up into a vertical fan.
  tailGeo.rotateX(Math.PI / 2);
  tailGeo.rotateZ(Math.PI / 2);
  const tail = new THREE.Mesh(tailGeo, finMat);
  tail.position.z = -0.16;
  const tailPivot = new THREE.Group();
  tailPivot.add(tail);
  fish.add(tailPivot);
  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.06, 3), finMat);
  dorsal.scale.set(0.2, 1, 1.4);
  dorsal.position.set(0, 0.065, -0.02);
  fish.add(dorsal);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 5), new THREE.MeshStandardMaterial({ color: '#111' }));
    eye.position.set(s * 0.035, 0.015, 0.15);
    fish.add(eye);
  }
  fish.userData.tail = tailPivot;
  fish.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return fish;
}

export function createSplash() {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({ color: '#e8f4f8', transparent: true, opacity: 0, depthWrite: false });
  const rings = [0, 1].map(() => {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 32), ringMat.clone());
    r.rotation.x = -Math.PI / 2;
    group.add(r);
    return r;
  });
  const n = 18;
  const drops = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)),
    new THREE.PointsMaterial({ color: '#f4fbff', size: 0.045, transparent: true, opacity: 0, depthWrite: false })
  );
  group.add(drops);
  const vel = Array.from({ length: n }, () => new THREE.Vector3());
  let t = Infinity;

  return {
    group,
    burst(x, z) {
      group.position.set(x, WATER_LEVEL + 0.02, z);
      vel.forEach((v) => {
        const a = rng() * Math.PI * 2, s = 0.4 + rng() * 0.9;
        v.set(Math.cos(a) * s, 1.4 + rng() * 1.4, Math.sin(a) * s);
      });
      drops.geometry.attributes.position.array.fill(0);
      t = 0;
    },
    update(dt) {
      if (t > 2) { group.visible = false; return; }
      group.visible = true;
      t += dt;
      rings.forEach((r, i) => {
        const k = Math.max(0, t - i * 0.25);
        r.scale.setScalar(0.08 + k * 0.55);
        r.material.opacity = Math.max(0, 0.55 - k * 0.35);
      });
      const pos = drops.geometry.attributes.position;
      for (let i = 0; i < vel.length; i++) {
        vel[i].y -= 9.8 * dt;
        const y = Math.max(0, pos.getY(i) + vel[i].y * dt);
        pos.setXYZ(i, pos.getX(i) + vel[i].x * dt, y, pos.getZ(i) + vel[i].z * dt);
      }
      pos.needsUpdate = true;
      drops.material.opacity = Math.max(0, 0.9 - t * 1.1);
    },
  };
}

// Now and then a trout leaps out of the river somewhere near the player.
export function createFishJumps() {
  const group = new THREE.Group();
  const fish = createTrout();
  fish.visible = false;
  group.add(fish);
  const splashes = [createSplash(), createSplash()];
  splashes.forEach((s) => group.add(s.group));

  let wait = 4 + rng() * 6;
  let jump = null;
  const start = new THREE.Vector3(), end = new THREE.Vector3(), prev = new THREE.Vector3(), vel = new THREE.Vector3();

  return {
    group,
    update(dt, playerPos) {
      splashes.forEach((s) => s.update(dt));
      if (!jump) {
        wait -= dt;
        if (wait > 0) return;
        // Pick a spot within sight, along the river near the player.
        const r = riverAt(riverAlong(playerPos.x, playerPos.z) + (rng() - 0.5) * 60);
        const off = (rng() - 0.5) * (RIVER_HALF_WIDTH + riverWiden(r.s)) * 1.1;
        const x = r.x - r.tz * off, z = r.z + r.tx * off;
        if (Math.hypot(x - playerPos.x, z - playerPos.z) > 45) { wait = 1; return; }
        const along = Math.atan2(r.tx, r.tz);
        const dir = new THREE.Vector3(Math.sin(along), 0, Math.cos(along)).multiplyScalar(rng() < 0.5 ? 1 : -1);
        const length = 0.9 + rng() * 0.8;
        start.set(x, WATER_LEVEL, z);
        end.copy(start).addScaledVector(dir, length);
        jump = { t: 0, duration: 0.65 + length * 0.2, height: 0.45 + rng() * 0.45 };
        fish.visible = true;
        fish.scale.setScalar(0.8 + rng() * 0.6);
        splashes[0].burst(start.x, start.z);
        return;
      }
      jump.t += dt;
      const k = jump.t / jump.duration;
      if (k >= 1) {
        splashes[1].burst(end.x, end.z);
        fish.visible = false;
        jump = null;
        wait = 6 + rng() * 12;
        return;
      }
      prev.copy(fish.position);
      fish.position.lerpVectors(start, end, k);
      fish.position.y = WATER_LEVEL + 4 * jump.height * k * (1 - k) - 0.08;
      // Nose follows the arc; tail flicks while airborne.
      vel.subVectors(fish.position, prev);
      if (vel.lengthSq() > 1e-8) fish.lookAt(vel.add(fish.position));
      fish.userData.tail.rotation.y = Math.sin(jump.t * 40) * 0.5;
    },
  };
}
