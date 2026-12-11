import * as THREE from 'three';

// The wagon materials as they lie on the ground, one maker per kind of the catalogue's MATERIALS.
// Bright and faintly lit: plain grey nails vanished in the grass.
const grey = new THREE.MeshStandardMaterial({ color: '#d4d8de', roughness: 0.3, metalness: 0.6, emissive: '#5c6168', emissiveIntensity: 0.6 });
const rubber = new THREE.MeshStandardMaterial({ color: '#1d1d20', roughness: 0.9 });
const nailGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.09, 5).rotateZ(Math.PI / 2);
const headGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.006, 6).rotateZ(Math.PI / 2);
const coilGeo = new THREE.TorusGeometry(0.075, 0.016, 6, 16).rotateX(Math.PI / 2);
// Glass glows a little so the bulb reads in the grass.
const bulbGlass = new THREE.MeshStandardMaterial({ color: '#fff7d6', roughness: 0.1, emissive: '#ffe9a0', emissiveIntensity: 0.5, transparent: true, opacity: 0.85 });
const rustyRed = new THREE.MeshStandardMaterial({ color: '#7a2f22', roughness: 0.75, metalness: 0.3 });
const casing = new THREE.MeshStandardMaterial({ color: '#2d3a45', roughness: 0.6 });
const brass = new THREE.MeshStandardMaterial({ color: '#c9a64a', roughness: 0.35, metalness: 0.8 });
const lens = new THREE.MeshStandardMaterial({ color: '#dfe8ee', roughness: 0.05, emissive: '#9fb3c0', emissiveIntensity: 0.4 });
const lying = (geo) => geo.rotateZ(Math.PI / 2);

export const MATERIAL_MODELS = {
  nails() {
    const g = new THREE.Group();
    for (let i = 0; i < 9; i++) {
      const n = new THREE.Mesh(nailGeo, grey);
      const head = new THREE.Mesh(headGeo, grey);
      head.position.x = 0.045;
      n.add(head);
      n.position.set((i % 3 - 1) * 0.02, 0.012 + Math.floor(i / 3) * 0.014, ((i * 7) % 5 - 2) * 0.012);
      n.rotation.y = i * 0.9;
      g.add(n);
    }
    return g;
  },
  strips() {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Mesh(coilGeo, rubber);
      c.position.y = 0.016 + i * 0.03;
      c.scale.setScalar(1 - i * 0.08);
      g.add(c);
    }
    return g;
  },
  bulb() {
    const g = new THREE.Group();
    const glass = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10).scale(1, 1.2, 1), bulbGlass);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.04, 10), grey);
    base.position.y = -0.06;
    g.add(glass, base);
    // On its side in the grass.
    g.rotation.z = Math.PI / 2 - 0.25;
    g.position.y = 0.045;
    const holder = new THREE.Group();
    holder.add(g);
    return holder;
  },
  flashlight() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(lying(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 10)), rustyRed);
    const head = new THREE.Mesh(lying(new THREE.CylinderGeometry(0.042, 0.027, 0.06, 12)), brass);
    head.position.x = 0.11;
    const glass = new THREE.Mesh(lying(new THREE.CircleGeometry(0.038, 12)).rotateY(Math.PI / 2), lens);
    glass.position.x = 0.141;
    const button = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.014), casing);
    button.position.set(0.02, 0.026, 0);
    g.add(body, head, glass, button);
    g.position.y = 0.04;
    return g;
  },
  battery() {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.1), casing);
    box.position.y = 0.05;
    g.add(box);
    for (const x of [-0.045, 0.045]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.025, 8), brass);
      post.position.set(x, 0.112, 0);
      g.add(post);
    }
    return g;
  },
};
