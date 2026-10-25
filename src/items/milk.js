import * as THREE from 'three';
import { groundHeight } from '../world/geography.js';

const REACH = 1.6;
const DRINK_TIME = 1.4;
const BOOST_TIME = 30;
const BOOST = 1.6;

function cartonTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f8f6f0';
  g.fillRect(0, 0, 128, 128);
  // Blue band, a little cow-spot pattern and the label.
  g.fillStyle = '#3f7fd0';
  g.fillRect(0, 84, 128, 44);
  g.fillStyle = '#1f1f24';
  for (const [x, y, r] of [[22, 22, 9], [92, 30, 12], [60, 14, 6], [104, 64, 7], [30, 62, 8]]) {
    g.beginPath();
    g.ellipse(x, y, r * 1.3, r, 0.4, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#ffffff';
  g.font = 'bold 30px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('MILK', 64, 116);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A carton with a gabled top, ~22 cm tall. Origin at its base.
function createCarton() {
  const g = new THREE.Group();
  const side = new THREE.MeshStandardMaterial({ map: cartonTexture(), roughness: 0.6 });
  const plain = new THREE.MeshStandardMaterial({ color: '#f8f6f0', roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, 0.1), [side, side, plain, plain, side, side]);
  body.position.y = 0.08;
  g.add(body);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0, 0.0707, 0.05, 4, 1), plain);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(1, 1, 1);
  roof.position.y = 0.185;
  g.add(roof);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.01), plain);
  fin.position.y = 0.215;
  g.add(fin);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// A carton of milk on the way, an item like the rope and the chock: E to pick it up (it hangs at the
// hip), then E with nothing else to do to drink it, which makes the farmer stronger for a while.
export function createMilk(scene, spot, character) {
  // Lying in the grass it is shown well oversized so it can be spotted while exploring.
  const carton = createCarton();
  carton.scale.setScalar(2.6);
  carton.rotation.y = 0.5;
  scene.add(carton);
  // Carried at the left hip, against the shorts (body space is the unscaled body).
  const worn = createCarton();
  worn.scale.setScalar(0.8 / 0.65);
  worn.position.set(0.3, 0.36, 0.1);
  worn.rotation.set(0, 0.4, -0.15);
  worn.visible = false;
  character.attach(worn);
  // The one being drunk, tipped up with its spout at the lips.
  const inHand = createCarton();
  inHand.scale.setScalar(1 / 0.65);
  const tilt = -1.15, len = 0.23 / 0.65;
  inHand.rotation.set(tilt, 0, 0);
  inHand.position.set(0, -Math.cos(tilt) * len, -Math.sin(tilt) * len);
  inHand.visible = false;
  character.hold(inHand);

  let state = 'hidden';
  let drinkT = 0, boost = 0;
  const near = (p) => state === 'ground' && Math.hypot(p.x - spot.x, p.z - spot.z) < REACH;

  // E near the carton: pick it up.
  function pickUp(p) {
    if (!near(p)) return false;
    state = 'carried';
    return true;
  }
  // E with nothing else to do while carrying it: drink.
  function drink() {
    if (state !== 'carried') return false;
    state = 'drinking';
    drinkT = 0;
    return true;
  }

  function update(dt) {
    carton.visible = state === 'ground';
    if (carton.visible) carton.position.set(spot.x, groundHeight(spot.x, spot.z), spot.z);
    worn.visible = state === 'carried';
    inHand.visible = state === 'drinking';
    if (state === 'drinking') {
      drinkT += dt;
      if (drinkT > DRINK_TIME) { state = 'gone'; boost = BOOST_TIME; }
    }
    boost = Math.max(0, boost - dt);
  }

  return {
    pickUp, drink, update,
    hint: (p) => (near(p) ? 'E: pick up the milk' : ''),
    // Shown when nothing else is on offer.
    get idleHint() { return state === 'carried' ? 'E: drink the milk' : ''; },
    // Back on the grass whenever its level (re)starts, gone otherwise.
    set available(on) { state = on ? 'ground' : 'hidden'; boost = 0; },
    get drinking() { return state === 'drinking'; },
    get power() { return boost > 0 ? BOOST : 1; },
    get boostLeft() { return boost; },
  };
}
