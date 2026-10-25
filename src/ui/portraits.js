import * as THREE from 'three';

// Head portraits for the lobby: a farmer posed alone in a little studio, rendered to the screen (still
// hidden by the loading screen) and the square in the middle copied out.
export function createPortraits(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e9d8b4');
  scene.add(new THREE.HemisphereLight('#fff6e0', '#8a7650', 2.6));
  const key = new THREE.DirectionalLight('#fff1d6', 3.2);
  key.position.set(1.5, 2.5, 3);
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 20);

  return function portrait(farmer) {
    const root = farmer.root, home = root.parent;
    const saved = { position: root.position.clone(), yaw: root.rotation.y, visible: root.visible };
    const tags = [];
    root.traverse((o) => { if (o.isSprite && o.visible) { tags.push(o); o.visible = false; } });
    scene.add(root);
    root.position.set(0, 0, 0);
    root.rotation.y = -0.3;
    root.visible = true;
    const { width, height } = renderer.domElement;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    camera.position.set(0.25, 1.03, 1.02);
    camera.lookAt(0, 1.0, 0);
    renderer.render(scene, camera);
    const out = document.createElement('canvas');
    out.width = out.height = 160;
    // Centre square of the canvas, whichever side is shorter (a phone held upright is taller than wide).
    const side = Math.min(width, height);
    out.getContext('2d').drawImage(renderer.domElement, (width - side) / 2, (height - side) / 2, side, side, 0, 0, 160, 160);
    home.add(root);
    root.position.copy(saved.position);
    root.rotation.y = saved.yaw;
    root.visible = saved.visible;
    tags.forEach((t) => { t.visible = true; });
    return out.toDataURL('image/png');
  };
}
