import * as THREE from 'three';
import { groundHeight } from '../world/geography.js';

const ARRIVE = 2.2;

function checkerTexture() {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 64;
  const g = c.getContext('2d');
  const n = 12;
  for (let y = 0; y < 8; y++) for (let x = 0; x < n; x++) {
    g.fillStyle = (x + y) % 2 ? '#1d1b1a' : '#f6f1e6';
    g.fillRect(x * 8, y * 8, 8, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The finish: a glowing ring on the grass with a chequered flag behind it (on the far side from
// where the wagon arrives). Bring the wagon inside the ring to win; confetti and a short celebration follow.
export function createGoal(scene, center, facingFrom, colliders) {
  const group = new THREE.Group();
  scene.add(group);
  const openAngle = Math.atan2(facingFrom.z - center.z, facingFrom.x - center.x);
  const at = (a, r) => ({ x: center.x + Math.cos(a) * r, z: center.z + Math.sin(a) * r });
  const gy = (p) => groundHeight(p.x, p.z);

  // Glowing ring on the grass marking where the wagon has to stop.
  const ringPts = [];
  for (let i = 0; i < 64; i++) {
    const p = at((i / 64) * Math.PI * 2, ARRIVE + 0.3);
    ringPts.push(new THREE.Vector3(p.x, gy(p) + 0.05, p.z));
  }
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd75e', transparent: true, opacity: 0.7, depthWrite: false });
  group.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ringPts, true), 128, 0.06, 6, true), ringMat));

  // Chequered flag just behind the ring.
  const fp = at(openAngle + Math.PI, ARRIVE + 1.2);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.4, 8), new THREE.MeshStandardMaterial({ color: '#d8d2c4', roughness: 0.5, metalness: 0.3 }));
  pole.position.set(fp.x, gy(fp) + 1.6, fp.z);
  pole.castShadow = true;
  group.add(pole);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshStandardMaterial({ color: '#e0b440', metalness: 0.6, roughness: 0.3 }));
  ball.position.set(fp.x, gy(fp) + 3.33, fp.z);
  group.add(ball);
  const clothGeo = new THREE.PlaneGeometry(1.3, 0.85, 16, 6);
  clothGeo.translate(0.65, 0, 0);
  const restX = clothGeo.attributes.position.array.slice();
  const cloth = new THREE.Mesh(clothGeo, new THREE.MeshStandardMaterial({ map: checkerTexture(), side: THREE.DoubleSide, roughness: 0.8 }));
  cloth.position.set(fp.x, gy(fp) + 2.85, fp.z);
  cloth.rotation.y = -openAngle + Math.PI / 2;
  cloth.castShadow = true;
  group.add(cloth);
  colliders.push({ x: fp.x, z: fp.z, r: 0.15 });

  // Confetti for the win.
  const N = 400;
  const confetti = new THREE.Points(
    new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
      .setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3)),
    new THREE.PointsMaterial({ size: 0.09, vertexColors: true, transparent: true, depthWrite: false })
  );
  confetti.visible = false;
  confetti.frustumCulled = false;
  group.add(confetti);
  const cVel = Array.from({ length: N }, () => new THREE.Vector3());
  let confettiT = 0;
  function burst() {
    const pos = confetti.geometry.attributes.position, col = confetti.geometry.attributes.color;
    const palette = ['#ff5a5a', '#ffd75e', '#5ad1ff', '#8cff7a', '#ff9de6', '#ffffff'].map((c) => new THREE.Color(c));
    const y = gy(center) + 2.5;
    for (let i = 0; i < N; i++) {
      pos.setXYZ(i, center.x, y, center.z);
      const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 4;
      cVel[i].set(Math.cos(a) * s, 4 + Math.random() * 5, Math.sin(a) * s);
      const c = palette[i % palette.length];
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    confetti.visible = true;
    confettiT = 0;
  }

  let t = 0, active = true;
  function update(dt, wagonPos) {
    t += dt;
    // The current finish pulses; a finish already reached glows faintly.
    ringMat.opacity = active ? 0.45 + Math.sin(t * 3) * 0.25 : 0.2;
    // Flag ripples more towards its free end (not worth animating while the flag is hidden).
    if (group.visible) {
      const p = clothGeo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = restX[i * 3], y = restX[i * 3 + 1];
        p.setZ(i, Math.sin(x * 4 - t * 6 + y) * 0.09 * x);
      }
      p.needsUpdate = true;
      clothGeo.computeVertexNormals();
    }

    if (confetti.visible) {
      confettiT += dt;
      const pos = confetti.geometry.attributes.position;
      for (let i = 0; i < N; i++) {
        cVel[i].y -= 6 * dt;
        cVel[i].multiplyScalar(Math.exp(-1.2 * dt));
        pos.setXYZ(i, pos.getX(i) + cVel[i].x * dt, pos.getY(i) + cVel[i].y * dt, pos.getZ(i) + cVel[i].z * dt);
      }
      pos.needsUpdate = true;
      confetti.material.opacity = Math.max(0, 1 - confettiT / 4);
      if (confettiT > 4) confetti.visible = false;
    }
    return Math.hypot(wagonPos.x - center.x, wagonPos.z - center.z);
  }

  return {
    update, burst, arriveRadius: ARRIVE, center,
    set visible(v) { group.visible = v; },
    set active(v) { active = v; },
  };
}
