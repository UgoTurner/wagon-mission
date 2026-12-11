import * as THREE from 'three';

// Top of the wagon's front board, in cart space (the torch holder is on the front left post).
export const HEADLIGHT_SPOT = new THREE.Vector3(0, 1.42, 1.42);

// The headlight the workshop makes from a bulb, an old flashlight and a battery: a brass lamp on the
// front board throwing a beam ahead. Its light is always in the scene, only dark until fitted: adding
// a light later would recompile every lit material's shader.
export function createHeadlight() {
  const root = new THREE.Group();
  root.position.copy(HEADLIGHT_SPOT);

  const lamp = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: '#b08a3a', roughness: 0.35, metalness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.7 });
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.2, 14).rotateX(Math.PI / 2), brass);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.015, 6, 16), brass);
  rim.position.z = 0.1;
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.1, 16), new THREE.MeshBasicMaterial({ color: '#fff4d6' }));
  lens.position.z = 0.101;
  const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.05), dark);
  bracket.position.y = -0.12;
  lamp.add(housing, rim, lens, bracket);
  lamp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  lamp.visible = false;
  root.add(lamp);

  // A soft halo on the lens, seen from in front.
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: '#fff0c8', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  halo.position.z = 0.14;
  halo.scale.setScalar(0.9);
  halo.visible = false;
  root.add(halo);

  const beam = new THREE.SpotLight('#fff1d0', 0, 34, 0.5, 0.55, 1.2);
  // Tipped a little down, so the beam lands on the way ahead.
  beam.target.position.set(0, -1.1, 10);
  root.add(beam, beam.target);

  let fitted = false;
  return {
    root,
    set(on) {
      if (on === fitted) return;
      fitted = on;
      lamp.visible = halo.visible = on;
      beam.intensity = on ? 70 : 0;
    },
    get fitted() { return fitted; },
  };
}

function haloTexture() {
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
      data.set([255, 255, 255, Math.round(Math.max(0, 1 - d) ** 2.5 * 255)], (y * n + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.needsUpdate = true;
  return tex;
}
