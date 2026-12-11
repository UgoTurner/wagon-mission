import * as THREE from 'three';

const scale = new THREE.Vector3();

// Every shadow caster is drawn a second time, into the shadow map. Parts too small for their shadow to
// be seen (eyes, rivets, hooves, stitches) stop casting one: on a cow that is most of its meshes.
// minRadius: in metres, of the part's bounding sphere as it stands in the world.
export function dropSmallShadows(root, minRadius) {
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const s = o.getWorldScale(scale);
    if (o.geometry.boundingSphere.radius * Math.max(s.x, s.y, s.z) < minRadius) o.castShadow = false;
  });
}
