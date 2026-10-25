import * as THREE from 'three';
import { mulberry32, heightAt } from '../world/geography.js';

function wingGeometry(side) {
  // Long swept-back swallow wing, root at the origin, extending along +x (mirrored for the left).
  const pts = [[0, 0.05], [0.12, 0.06], [0.26, 0.02], [0.4, -0.08], [0.3, -0.07], [0.15, -0.06], [0, -0.05]];
  const pos = [];
  for (let i = 1; i < pts.length - 1; i++) {
    for (const k of [0, i, i + 1]) pos.push(pts[k][0] * side, 0, pts[k][1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function createBird(mats) {
  const bird = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), mats.back);
  body.scale.set(0.9, 0.85, 2.2);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), mats.belly);
  belly.scale.set(0.85, 0.7, 1.9);
  belly.position.set(0, -0.012, 0.01);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), mats.back);
  head.position.set(0, 0.01, 0.13);
  const throat = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), mats.throat);
  throat.position.set(0, -0.02, 0.15);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.04, 6), mats.beak);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.005, 0.19);
  bird.add(body, belly, head, throat, beak);

  // Forked tail.
  for (const s of [-1, 1]) {
    const streamer = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.004, 0.16), mats.back);
    streamer.position.set(s * 0.025, 0, -0.17);
    streamer.rotation.y = s * 0.25;
    bird.add(streamer);
  }

  const wings = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.04, 0.02, 0.02);
    pivot.add(new THREE.Mesh(wingGeometry(s), mats.wing));
    bird.add(pivot);
    wings.push({ pivot, s });
  }
  bird.userData.wings = wings;
  bird.scale.setScalar(1.6);
  return bird;
}

const _p = new THREE.Vector3(), _v = new THREE.Vector3();

class Flock {
  constructor(center, { count, radius, height, speed, seed }, mats, scene) {
    this.rng = mulberry32(seed);
    this.center = center;
    this.radius = radius;
    this.height = height + heightAt(center.x, center.z);
    this.speed = speed;
    this.t = this.rng() * 100;
    this.birds = [];
    for (let i = 0; i < count; i++) {
      const mesh = createBird(mats);
      scene.add(mesh);
      this.birds.push({
        mesh,
        lag: i * 0.35 + this.rng() * 0.3,
        offset: new THREE.Vector3((this.rng() - 0.5) * 8, (this.rng() - 0.5) * 3, (this.rng() - 0.5) * 8),
        wob: this.rng() * 10,
        flapTimer: this.rng() * 2,
        flapping: true,
        flapPhase: this.rng() * 6,
        prev: new THREE.Vector3(),
        bank: 0,
        heading: 0,
      });
    }
  }

  path(t, out) {
    // Lazy looping figure-eight above the meadow.
    const a = t * this.speed / this.radius;
    out.set(
      this.center.x + Math.sin(a) * this.radius,
      this.height + Math.sin(a * 1.7) * 4 + Math.sin(a * 0.43) * 3,
      this.center.z + Math.sin(a * 2) * this.radius * 0.5
    );
    return out;
  }

  update(dt) {
    this.t += dt;
    const p = _p, v = _v;
    for (const b of this.birds) {
      this.path(this.t - b.lag, p);
      p.add(b.offset);
      p.x += Math.sin(this.t * 0.9 + b.wob) * 1.5;
      p.y += Math.sin(this.t * 1.3 + b.wob * 2) * 0.8;
      p.z += Math.cos(this.t * 0.7 + b.wob) * 1.5;
      v.subVectors(p, b.mesh.position);
      const first = b.prev.lengthSq() === 0;
      b.mesh.position.copy(p);
      if (first || dt === 0) { b.prev.copy(p); continue; }
      v.divideScalar(dt);
      const heading = Math.atan2(v.x, v.z);
      let turn = heading - b.heading;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      b.heading = heading;
      b.bank = THREE.MathUtils.damp(b.bank, THREE.MathUtils.clamp(-turn / dt * 0.25, -0.9, 0.9), 4, dt);
      const pitch = Math.atan2(v.y, Math.hypot(v.x, v.z));
      b.mesh.rotation.set(-pitch, heading, b.bank, 'YXZ');

      // Alternate bursts of flapping with glides; always flap when climbing.
      b.flapTimer -= dt;
      if (b.flapTimer < 0) {
        b.flapping = !b.flapping;
        b.flapTimer = b.flapping ? 0.6 + this.rng() * 1.2 : 0.8 + this.rng() * 1.8;
      }
      const flap = b.flapping || v.y > 1.5;
      b.flapPhase += dt * (flap ? 16 : 0);
      b.wingAngle = flap ? Math.sin(b.flapPhase) * 0.9 : THREE.MathUtils.damp(b.wingAngle ?? 0, -0.12, 6, dt);
      for (const w of b.mesh.userData.wings) w.pivot.rotation.z = -b.wingAngle * w.s;
      b.prev.copy(p);
    }
  }
}

export function createBirds(scene, around) {
  const mats = {
    back: new THREE.MeshStandardMaterial({ color: '#1e2a4a', roughness: 0.5, metalness: 0.2 }),
    wing: new THREE.MeshStandardMaterial({ color: '#1a2238', roughness: 0.6, side: THREE.DoubleSide }),
    belly: new THREE.MeshStandardMaterial({ color: '#f3ead8', roughness: 0.8 }),
    throat: new THREE.MeshStandardMaterial({ color: '#a8432a', roughness: 0.8 }),
    beak: new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.5 }),
  };
  const flocks = [
    new Flock(new THREE.Vector3(around.x + 10, 0, around.z + 25), { count: 7, radius: 45, height: 22, speed: 11, seed: 1 }, mats, scene),
    new Flock(new THREE.Vector3(around.x - 30, 0, around.z + 70), { count: 9, radius: 60, height: 32, speed: 13, seed: 2 }, mats, scene),
    new Flock(new THREE.Vector3(around.x + 20, 0, around.z - 10), { count: 3, radius: 22, height: 16, speed: 9, seed: 3 }, mats, scene),
  ];
  return { update: (dt) => flocks.forEach((f) => f.update(dt)) };
}
