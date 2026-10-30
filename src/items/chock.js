import * as THREE from 'three';
import { groundHeight } from '../world/geography.js';

const PICK_REACH = 1.3;
const WHEEL_REACH = 1.3;

// A wooden wedge with a rope loop to carry it by. Its sloped face points +z (towards the tyre).
function createWedge() {
  const g = new THREE.Group();
  const shape = new THREE.Shape([new THREE.Vector2(-0.14, 0), new THREE.Vector2(0.14, 0), new THREE.Vector2(-0.14, 0.13)]);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 });
  geo.translate(0, 0, -0.11);
  // Shape x runs along the wagon (z), extrusion across it (x).
  geo.rotateY(-Math.PI / 2);
  const wood = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#9a6b3f', roughness: 0.85 }));
  wood.castShadow = true;
  g.add(wood);
  const loop = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 5, 16), new THREE.MeshStandardMaterial({ color: '#c4a065', roughness: 0.95 }));
  loop.position.set(0, 0.11, -0.13);
  loop.rotation.y = Math.PI / 2;
  g.add(loop);
  return g;
}

// The wheel chock: pick it up with E, wedge it behind a wagon wheel with E so the wagon cannot roll
// back, and take it back with E. The wagon can still be pushed forward off it.
export function createChock(scene, start, wagon, actors) {
  const wedge = createWedge();
  scene.add(wedge);
  // Carried on the back, hung from a twine cord worn across the body (crossing the rope sash).
  // Built in the character's unscaled body space; the wedge lies flat against the back.
  const worn = new THREE.Group();
  const twine = new THREE.MeshStandardMaterial({ color: '#d9c393', roughness: 1 });
  const cordGeo = new THREE.TorusGeometry(0.39, 0.012, 5, 48);
  cordGeo.scale(1, 0.75, 1);
  const cord = new THREE.Mesh(cordGeo, twine);
  cord.rotation.set(Math.PI / 2, 0, 0);
  const sling = new THREE.Group();
  sling.position.set(0, 0.64, 0);
  sling.rotation.z = -0.62;
  sling.add(cord);
  worn.add(sling);
  const back = createWedge();
  back.scale.setScalar(1.2);
  // Flat base against the back (just outside the fur and the sash), thick end up, between the shoulder blades.
  back.rotation.set(-Math.PI / 2, Math.PI, 0, 'XYZ');
  back.position.set(0, 0.6, -0.31);
  worn.add(back);
  // Short tie from the top of the wedge up to the cord.
  const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 4), twine);
  tie.position.set(0, 0.8, -0.33);
  worn.add(tie);
  worn.visible = false;

  let state = 'ground';
  let holder = null;
  let placed = null;
  let wornOn = null;
  const spot = { x: start.x, z: start.z, yaw: 0.8 };
  const flat = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);

  function nearestWheel(p) {
    let best = -1, bestD = WHEEL_REACH;
    // Only the rear wheels take the chock.
    wagon.wheelPositions().slice(0, 2).forEach((w, i) => {
      const d = flat(p, w);
      if (d < bestD) { best = i; bestD = d; }
    });
    return best;
  }

  function wedgeAt(wheel) {
    Object.assign(spot, wagon.chockSpot(wheel));
    placed = { x: spot.x, z: spot.z, wheel };
    wagon.chocks.push(placed);
    state = 'wedged';
    holder = null;
  }
  function unwedge() {
    if (placed) { wagon.chocks.splice(wagon.chocks.indexOf(placed), 1); placed = null; }
  }
  const dropAt = (p, yaw) => {
    Object.assign(spot, { x: p.x + Math.sin(yaw) * 0.5, z: p.z + Math.cos(yaw) * 0.5, yaw });
    state = 'ground';
    holder = null;
  };

  // E key, before the rope gets its turn: returns true when the chock used the key press.
  function interact(actor, p) {
    if (state === 'carried') {
      if (holder !== actor) return false;
      const wheel = nearestWheel(p);
      if (wheel < 0) return false;
      wedgeAt(wheel);
      return true;
    }
    if (flat(p, spot) > PICK_REACH) return false;
    unwedge();
    state = 'carried';
    holder = actor;
    return true;
  }

  // Drop it where the farmer stands (E with nothing else to do).
  function drop(actor, p) {
    if (state !== 'carried' || holder !== actor) return false;
    dropAt(p, actors.get(actor)?.getFacing() ?? 0);
    return true;
  }

  // The holder left: put it down where they stood.
  function releaseActor(id, p) {
    if (state === 'carried' && holder === id) dropAt(p, spot.yaw);
  }

  function hint(actor, p) {
    if (state === 'carried') return holder === actor && nearestWheel(p) >= 0 ? 'E: wedge the chock behind the wheel' : '';
    if (flat(p, spot) < PICK_REACH) return state === 'wedged' ? 'E: take the chock back' : 'E: pick up the wheel chock';
    return '';
  }

  // Worn on the holder's body; nothing worn when that actor is not registered (yet).
  function syncWorn() {
    const target = state === 'carried' ? actors.get(holder) ?? null : null;
    if (target !== wornOn) {
      worn.removeFromParent();
      wornOn = target;
      if (target) target.character.attach(worn);
    }
    worn.visible = target !== null;
  }

  function update() {
    syncWorn();
    wedge.visible = state !== 'carried';
    if (wedge.visible) {
      wedge.position.set(spot.x, groundHeight(spot.x, spot.z), spot.z);
      wedge.rotation.set(0, spot.yaw, 0);
    }
  }

  const snapshot = () => ({ state, holder, x: spot.x, z: spot.z, yaw: spot.yaw, wheel: placed ? placed.wheel : -1 });

  function applySnapshot(s) {
    unwedge();
    Object.assign(spot, { x: s.x, z: s.z, yaw: s.yaw });
    state = s.state;
    holder = s.state === 'carried' ? s.holder : null;
    if (state === 'wedged') {
      placed = { x: s.x, z: s.z, wheel: s.wheel };
      wagon.chocks.push(placed);
    }
    syncWorn();
  }

  return {
    interact, drop, hint, update, releaseActor, snapshot, applySnapshot,
    carried: (actor) => state === 'carried' && holder === actor,
    get wedged() { return state === 'wedged'; },
  };
}
