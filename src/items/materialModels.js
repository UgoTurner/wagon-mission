import * as THREE from 'three';

// The wagon materials as they lie on the ground, one maker per kind of the catalogue's MATERIALS.
// Bright and faintly lit: plain grey nails vanished in the grass.
const grey = new THREE.MeshStandardMaterial({ color: '#d4d8de', roughness: 0.3, metalness: 0.6, emissive: '#5c6168', emissiveIntensity: 0.6 });
const rubber = new THREE.MeshStandardMaterial({ color: '#1d1d20', roughness: 0.9 });
const nailGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.09, 5).rotateZ(Math.PI / 2);
const headGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.006, 6).rotateZ(Math.PI / 2);
const coilGeo = new THREE.TorusGeometry(0.075, 0.016, 6, 16).rotateX(Math.PI / 2);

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
};
