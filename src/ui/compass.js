import * as THREE from 'three';

// Compass strip: where the camera looks, with the cardinal points and some tracked markers.
// North is -z; bearings go clockwise (east is +x).
export function createCompass(camera, markers) {
  const marks = document.querySelector('#compass .marks');
  const width = 440, pxPerRad = width / Math.PI;
  const items = [];
  const add = (el, bearing) => {
    marks.appendChild(el);
    items.push({ el, bearing, left: null, shown: null });
  };
  for (let deg = 0; deg < 360; deg += 15) {
    const el = document.createElement('div');
    const card = { 0: 'N', 90: 'E', 180: 'S', 270: 'O' }[deg] ?? { 45: 'NE', 135: 'SE', 225: 'SO', 315: 'NO' }[deg];
    if (card) { el.className = `card${deg === 0 ? ' n' : ''}`; el.textContent = card; } else el.className = `tick${deg % 45 === 0 ? ' big' : ''}`;
    const rad = THREE.MathUtils.degToRad(deg);
    add(el, () => rad);
  }
  const bearingTo = (p) => Math.atan2(p.x - camera.position.x, -(p.z - camera.position.z));
  for (const { glyph, color, target } of markers) {
    const el = document.createElement('div');
    el.className = 'mk';
    el.textContent = glyph;
    el.style.color = color;
    add(el, () => bearingTo(target()));
  }

  const camDir = new THREE.Vector3();
  function update() {
    camera.getWorldDirection(camDir);
    const heading = Math.atan2(camDir.x, -camDir.z);
    for (const it of items) {
      const b = it.bearing() - heading;
      const d = Math.atan2(Math.sin(b), Math.cos(b));
      const shown = Math.abs(d) < Math.PI / 2;
      if (shown !== it.shown) { it.shown = shown; it.el.style.display = shown ? 'block' : 'none'; }
      if (!shown) continue;
      // Whole pixels: sub-pixel moves restyle every mark every frame for no visible change.
      const left = Math.round(width / 2 + d * pxPerRad);
      if (left !== it.left) { it.left = left; it.el.style.left = `${left}px`; }
    }
  }

  return { update };
}
