import * as THREE from 'three';

const HEIGHT = 0.19;

// A name floating over a farmer's head, sized to the text; setText changes it in place.
export function nameTag(text) {
  const c = document.createElement('canvas');
  c.height = 48;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  function setText(t) {
    g.font = '600 24px system-ui, sans-serif';
    const w = Math.max(128, Math.ceil(g.measureText(t).width) + 44);
    if (c.width !== w) {
      c.width = w;
      // A canvas resize keeps the old texture size on the GPU: start a fresh one.
      tex.dispose();
    }
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = 'rgba(30, 20, 10, 0.55)';
    g.beginPath();
    g.roundRect(4, 6, c.width - 8, 36, 18);
    g.fill();
    g.fillStyle = '#fff3d8';
    g.font = '600 24px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(t, c.width / 2, 25);
    tex.needsUpdate = true;
    sprite.scale.set((HEIGHT * c.width) / c.height, HEIGHT, 1);
  }
  setText(text);
  sprite.userData.setText = setText;
  return sprite;
}
