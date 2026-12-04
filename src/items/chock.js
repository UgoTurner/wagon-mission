import * as THREE from 'three';
import { groundHeight, surfaceHeight } from '../world/geography.js';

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
  let state = 'ground';
  let holder = null;
  let placed = null;
  // y: on the bridge deck or the ground, decided where it was put down.
  const spot = { x: start.x, z: start.z, y: groundHeight(start.x, start.z), yaw: 0.8 };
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
    spot.y = surfaceHeight(spot.x, spot.z, wagon.root.position.y + 0.5);
    placed = { x: spot.x, z: spot.z, wheel };
    wagon.chocks.push(placed);
    state = 'wedged';
    holder = null;
  }
  function unwedge() {
    if (placed) { wagon.chocks.splice(wagon.chocks.indexOf(placed), 1); placed = null; }
  }
  const dropAt = (p, yaw) => {
    const x = p.x + Math.sin(yaw) * 0.5, z = p.z + Math.cos(yaw) * 0.5;
    Object.assign(spot, { x, z, y: surfaceHeight(x, z, (p.y ?? groundHeight(p.x, p.z)) + 0.5), yaw });
    state = 'ground';
    holder = null;
  };

  // E: pick it up, or wedge the wheel it is carried to. Returns true when the chock used the key press.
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

  // G: put it down in front of the farmer, for a teammate to pick up.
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
    if (state === 'carried') return holder === actor && nearestWheel(p) >= 0 ? 'E : caler la roue' : '';
    if (flat(p, spot) < PICK_REACH) return state === 'wedged' ? 'E : reprendre la cale' : 'E : ramasser la cale';
    return '';
  }


  function update() {
    wedge.visible = state !== 'carried';
    if (wedge.visible) {
      wedge.position.set(spot.x, spot.y, spot.z);
      wedge.rotation.set(0, spot.yaw, 0);
    }
  }

  const snapshot = () => ({ state, holder, x: spot.x, y: spot.y, z: spot.z, yaw: spot.yaw, wheel: placed ? placed.wheel : -1 });

  function applySnapshot(s) {
    unwedge();
    Object.assign(spot, { x: s.x, z: s.z, y: Number.isFinite(s.y) ? s.y : groundHeight(s.x, s.z), yaw: s.yaw });
    state = s.state;
    holder = s.state === 'carried' ? s.holder : null;
    if (state === 'wedged') {
      placed = { x: s.x, z: s.z, wheel: s.wheel };
      wagon.chocks.push(placed);
    }
  }

  return {
    interact, drop, hint, update, releaseActor, snapshot, applySnapshot,
    carried: (actor) => state === 'carried' && holder === actor,
    get wedged() { return state === 'wedged'; },
  };
}
