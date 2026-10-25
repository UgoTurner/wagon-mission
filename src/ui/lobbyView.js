import * as THREE from 'three';

// Lobby camera: the farmer stands facing the camera, turning slowly on their own or dragged round.
// A click on the farmer (not a drag) makes them wave; now and then they wave unprompted.
export function createLobbyView({ camera, canvas, character, player, uniforms, face, isOpen }) {
  const view = { yaw: 0, drag: null, idle: 0, moved: 0, nextWave: 4 + Math.random() * 4 };
  const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2();
  const play = () => {
    if (character.waving) return;
    character.wave();
    view.nextWave = 8 + Math.random() * 10;
  };
  canvas.addEventListener('pointerdown', (e) => { if (isOpen()) { view.drag = e.clientX; view.moved = 0; } });
  addEventListener('pointerup', (e) => {
    if (view.drag !== null && view.moved < 6 && e.target === canvas) {
      pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      if (raycaster.intersectObject(character.root, true).length) play();
    }
    view.drag = null;
  });
  addEventListener('pointermove', (e) => {
    if (!isOpen() || view.drag === null) return;
    view.yaw += (e.clientX - view.drag) * 0.012;
    view.moved += Math.abs(e.clientX - view.drag);
    view.drag = e.clientX;
    view.idle = 0;
  });

  function update(dt) {
    const p = player.position;
    // Sways gently on its own until dragged; settles back to facing the camera after a while.
    view.idle += dt;
    if (view.drag === null && view.idle > 3) view.yaw = THREE.MathUtils.damp(view.yaw, Math.sin(uniforms.uTime.value * 0.5) * 0.45, 1.5, dt);
    character.root.rotation.y = face + view.yaw;
    if (view.drag === null && !character.waving && (view.nextWave -= dt) <= 0) play();
    const fx = Math.sin(face), fz = Math.cos(face);
    // On a wide screen the farmer stands left of centre, clear of the panel on the right; on a narrow
    // one, above the panel at the bottom.
    const wide = innerWidth > 760;
    const dist = wide ? 2.5 : 3.4;
    camera.position.set(p.x + fx * dist, p.y + 1.2, p.z + fz * dist);
    const shift = wide ? 0.75 : 0;
    camera.lookAt(p.x + fz * shift, p.y + (wide ? 0.8 : 0.05), p.z - fx * shift);
  }

  return { update };
}
