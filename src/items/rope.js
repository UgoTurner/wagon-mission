import * as THREE from 'three';
import { groundHeight, surfaceHeight } from '../world/geography.js';

const MAX_LENGTH = 35;
// Pull of one farmer on the rope; going round a tree doubles it at the wagon (and halves its speed).
const PULL_FORCE = 300;
const ADVANTAGE = 2;
const HAND_HEIGHT = 0.55;
const TIE_REACH = 2;
const TREE_REACH = 1.4;
// The winch: staked in the ground, its ratchet crank winds the rope in. Weaker than a turn round a tree,
// but it works anywhere and never lets the wagon roll back.
const WINCH_ADVANTAGE = 1.25;
// The wagon stops this far from the winch; planting it any closer would leave nothing to wind.
const WINCH_MIN = 2.5;
const WINCH_PLANT = 4;
// Each press of E is a turn of the crank: it hauls for this long, and presses queue up to CRANK_MAX seconds.
const CRANK_TURN = 0.45;
const CRANK_MAX = 1.2;
const DRUM_RADIUS = 0.12;
const DRUM_HEIGHT = 0.55;
const CRANK_ARM = 0.2;
// The handle's middle, out from the drum's axis, and how far behind it the farmer stands.
const HANDLE_X = 0.5;
const CRANK_STAND = 0.5;
// The wagon this close to the trunk has arrived: the rope comes off the tree by itself.
const ARRIVE = 2.2;
// Teammates on the rope behind its holder, this far apart.
const MAX_HELPERS = 3;
const HELPER_GAP = 1.2;
const RINGS = 8;
const SEGMENTS = 220;

function ropeTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 16;
  const g = c.getContext('2d');
  g.fillStyle = '#c4a065';
  g.fillRect(0, 0, 64, 16);
  // Twisted strands: diagonal light and dark bands.
  for (let x = -16; x < 80; x += 8) {
    g.fillStyle = 'rgba(120, 85, 40, 0.55)';
    g.beginPath();
    g.moveTo(x, 0); g.lineTo(x + 3, 0); g.lineTo(x + 11, 16); g.lineTo(x + 8, 16);
    g.fill();
    g.fillStyle = 'rgba(255, 235, 190, 0.35)';
    g.fillRect(x + 4, 0, 1, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// The winch, facing +z (towards the wagon): a drum between two posts, a ratchet wheel and a crank on its right.
function createWinch(ropeMat) {
  const wood = new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.9 });
  const iron = new THREE.MeshStandardMaterial({ color: '#4a4d52', roughness: 0.6, metalness: 0.5 });
  const winch = new THREE.Group();
  const add = (parent, geo, mat, x, y, z) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); mesh.castShadow = true; parent.add(mesh); return mesh; };
  add(winch, new THREE.BoxGeometry(0.72, 0.06, 0.5), wood, 0, 0.03, 0);
  for (const x of [-0.29, 0.29]) add(winch, new THREE.BoxGeometry(0.06, 0.64, 0.26), wood, x, 0.36, 0);
  // Everything the crank turns.
  const spin = new THREE.Group();
  spin.position.y = DRUM_HEIGHT;
  winch.add(spin);
  add(spin, new THREE.CylinderGeometry(DRUM_RADIUS, DRUM_RADIUS, 0.5, 14), ropeMat, 0, 0, 0).rotation.z = Math.PI / 2;
  add(spin, new THREE.CylinderGeometry(0.17, 0.17, 0.03, 9), iron, -0.34, 0, 0).rotation.z = Math.PI / 2;
  add(spin, new THREE.BoxGeometry(0.03, CRANK_ARM + 0.04, 0.03), iron, 0.35, CRANK_ARM / 2, 0);
  const handle = add(spin, new THREE.CylinderGeometry(0.024, 0.024, 0.28, 8), wood, HANDLE_X, CRANK_ARM, 0);
  handle.rotation.z = Math.PI / 2;
  return { group: winch, spin, handle };
}

// A coil: a few stacked loops plus a loose end.
function createCoil(mat) {
  const coil = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.2 - i * 0.004, 0.022, 6, 28), mat);
    loop.rotation.x = Math.PI / 2 + (i % 2 ? 0.08 : -0.06);
    loop.position.y = 0.022 + i * 0.03;
    coil.add(loop);
  }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.32, 6), mat);
  tail.rotation.set(0, 0, Math.PI / 2 - 0.1);
  tail.position.set(0.32, 0.03, 0.05);
  coil.add(tail);
  coil.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return coil;
}

// Where the rope leaves the body: an invisible loop across it, from one shoulder to the opposite hip.
// The coil itself is not drawn on the farmer (the bag shows it). Built in the character's unscaled body space.
function createSash() {
  const sash = new THREE.Object3D();
  sash.position.set(0, 0.63, 0);
  sash.rotation.z = 0.62;
  return sash;
}

// The rope item and its uses: pick it up, tie it to the wagon (it pays out behind the farmer), then
// either pass it round a tree and walk away from the tree to haul the wagon towards it twice as hard,
// or plant the winch anywhere and crank the wagon in. Round a tree, teammates can take the taut rope
// and haul along; the winch is worked by one farmer only.
export function createRope(scene, start, wagon, trees, actors) {
  const mat = new THREE.MeshStandardMaterial({ map: ropeTexture(), roughness: 0.95 });
  const coil = createCoil(mat);
  coil.position.set(start.x, groundHeight(start.x, start.z), start.z);
  scene.add(coil);
  // Height the coil was put down from: on the bridge it lies on the deck, not in the river below.
  let coilFrom = Infinity;
  const sash = createSash();
  let used = 0;

  // The rope itself: a chain of thin cylinders laid along the rope's path.
  const segGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6, 1, true);
  segGeo.translate(0, 0.5, 0);
  segGeo.rotateX(Math.PI / 2);
  const line = new THREE.InstancedMesh(segGeo, mat, SEGMENTS);
  line.castShadow = true;
  line.frustumCulled = false;
  line.count = 0;
  scene.add(line);

  // Rings round the trunks the tied rope could go round, shown to its holder.
  const ringGeo = new THREE.TorusGeometry(1, 0.07, 6, 40);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffe08a', transparent: true, opacity: 0.8, depthWrite: false });
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, RINGS);
  rings.frustumCulled = false;
  rings.count = 0;
  scene.add(rings);
  const fresh = new THREE.Color('#ffffff'), spent = new THREE.Color('#ff7a5c');

  const winch = createWinch(mat);
  winch.group.visible = false;
  scene.add(winch.group);
  // W: where the winch is staked (its drum, once planted).
  const W = new THREE.Vector3();

  // 'ground', 'carried', 'tied' (paying out), 'winch' (wound on the planted winch), 'pulley' (taut round a tree).
  let state = 'ground';
  let holder = null, wornOn = null;
  let helpers = [];
  const isTaut = () => state === 'winch' || state === 'pulley';
  let front = true, tree = null, taken = 0;
  // Set when limitFeet already took in the slack this frame (solo: same machine as pullFrom).
  let slackTaken = false;
  // A: knot on the wagon, TA/TH: where the rope meets the trunk on the wagon's and the farmer's side, H: hands.
  const A = new THREE.Vector3(), TA = new THREE.Vector3(), TH = new THREE.Vector3(), H = new THREE.Vector3();

  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const trunkRadius = (t) => Math.max(0.2, t.r - 0.3);
  const nearestTree = (p) => {
    let best = null, bestD = Infinity;
    for (const t of trees) {
      const d = Math.hypot(p.x - t.x, p.z - t.z) - t.r;
      if (d < TREE_REACH && d < bestD) { best = t; bestD = d; }
    }
    return best;
  };
  // The rope only ties to the front board.
  const closestAnchor = (p) => ({ front: true, d: flat(p, wagon.anchor(true)) });
  // How the rope goes round the trunk: it arrives tangentially from the wagon (TA), wraps round the
  // far side (plus one full turn for grip) and leaves tangentially towards the farmer (TH).
  const wrapInfo = { a0: 0, span: 0, dir: 1, rad: 0, y: 0 };
  function treePoints() {
    const rad = trunkRadius(tree) + 0.04;
    const y = groundHeight(tree.x, tree.z) + 0.9;
    const angle = (p) => Math.atan2(p.z - tree.z, p.x - tree.x);
    const reach = (p) => Math.acos(Math.min(1, rad / Math.max(rad, Math.hypot(p.x - tree.x, p.z - tree.z))));
    const pa = angle(A), ra = reach(A), ph = angle(H), rh = reach(H);
    const mod = (v) => ((v % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    // Counter-clockwise or clockwise: keep the shorter wrap.
    const ccw = mod((ph - rh) - (pa + ra)), cw = mod((pa - ra) - (ph + rh));
    const dir = ccw <= cw ? 1 : -1;
    const a0 = dir > 0 ? pa + ra : pa - ra, a1 = dir > 0 ? ph - rh : ph + rh;
    Object.assign(wrapInfo, { a0, span: Math.min(ccw, cw), dir, rad, y });
    TA.set(tree.x + Math.cos(a0) * rad, y, tree.z + Math.sin(a0) * rad);
    // Leaves one full turn later, a little higher up the trunk.
    TH.set(tree.x + Math.cos(a1) * rad, y + 0.07, tree.z + Math.sin(a1) * rad);
  }
  // The coil round the trunk, as a helix from TA to TH.
  function addWrap() {
    const { a0, span, dir, rad, y } = wrapInfo;
    const total = span + Math.PI * 2;
    const n = Math.ceil((total / (Math.PI * 2)) * 36);
    for (let i = 1; i <= n; i++) {
      const k = i / n, a = a0 + dir * total * k;
      nextPt().set(tree.x + Math.cos(a) * rad, y + 0.07 * k, tree.z + Math.sin(a) * rad);
    }
  }
  // The rope runs out of the coil worn on the body, at its low end on the farmer's right hip,
  // a little to the front (sash space: the loop is an oval in its x/z plane).
  const S = new THREE.Vector3();
  function sashExit() {
    const a = Math.PI - 0.35, r = 0.385;
    sash.updateWorldMatrix(true, false);
    return sash.localToWorld(S.set(Math.cos(a) * r, 0, Math.sin(a) * r * 0.76));
  }
  let lastHands = null, lastPull = 0;
  const unwind = () => { crankUntil = 0; state = 'tied'; tree = null; lastHands = null; helpers = []; };
  const unwindToCarried = () => { state = 'carried'; tree = null; lastHands = null; helpers = []; };
  const nearTree = (p) => Math.hypot(p.x - tree.x, p.z - tree.z) - tree.r < TREE_REACH + 0.6;

  // The taut stretch the holder hauls on, from their feet towards the tree or the wagon: helpers line up on it.
  const lead = { x: 0, z: 0, dx: 0, dz: 0, len: 0 };
  function leadLine() {
    const f = actors.get(holder)?.position;
    if (!f || !isTaut()) return null;
    wagon.anchor(front, A);
    H.set(f.x, f.y + HAND_HEIGHT, f.z);
    if (state === 'pulley') treePoints();
    const far = state === 'pulley' ? TH : A;
    const dx = far.x - f.x, dz = far.z - f.z, len = Math.hypot(dx, dz) || 1;
    return Object.assign(lead, { x: f.x, z: f.z, dx: dx / len, dz: dz / len, len });
  }
  // Close enough to the rope, with room left on it. Never at the winch: one crank, one farmer, or a
  // big team would haul the wagon up any slope without pushing.
  function canJoin(p) {
    if (state === 'winch') return false;
    const l = leadLine();
    if (!l || helpers.length >= MAX_HELPERS || l.len < HELPER_GAP * (helpers.length + 1) + 0.8) return false;
    const rx = p.x - l.x, rz = p.z - l.z, along = rx * l.dx + rz * l.dz;
    return along > -1 && along < l.len && Math.abs(rx * l.dz - rz * l.dx) < 1.5 && Math.hypot(rx, rz) < 8;
  }
  const canPlant = (p) => flat(wagon.anchor(front, A), p) > WINCH_PLANT;
  function plant(p) {
    state = 'winch';
    tree = null;
    W.set(p.x, groundHeight(p.x, p.z) + DRUM_HEIGHT, p.z);
    taken = flat(wagon.anchor(front, A), W);
  }
  // Behind the handle, facing the wagon: the crank turns in front of the farmer, the handle across both fists.
  const side = new THREE.Vector2(), ahead = new THREE.Vector2();
  function crankSpot(out) {
    const dx = A.x - W.x, dz = A.z - W.z, d = Math.hypot(dx, dz) || 1;
    ahead.set(dx / d, dz / d);
    side.set(dz / d, -dx / d);
    return out.set(W.x + side.x * HANDLE_X - ahead.x * CRANK_STAND, 0, W.z + side.y * HANDLE_X - ahead.y * CRANK_STAND);
  }

  // E: pick it up, then tie, wind or untie it. Returns true when the rope used the key press. Only its holder can.
  // bagKey: pressed as the rope's bag key, which at the winch puts the winch away (E cranks).
  function interact(actor, p, bagKey = false) {
    if (state === 'winch' && bagKey && holder === actor) { unwind(); return true; }
    if (state === 'ground') {
      if (flat(p, coil.position) > 1.3) return false;
      state = 'carried';
      holder = actor;
      return true;
    }
    if (holder !== actor) {
      // A teammate takes the taut rope, or lets go of it.
      if (helpers.includes(actor)) { helpers = helpers.filter((id) => id !== actor); return true; }
      if (!canJoin(p)) return false;
      helpers.push(actor);
      return true;
    }
    if (state === 'carried') {
      const a = closestAnchor(p);
      if (a.d > TIE_REACH) return false;
      state = 'tied';
      front = a.front;
      return true;
    }
    if (state === 'tied') {
      if (closestAnchor(p).d < TIE_REACH * 0.8) { state = 'carried'; return true; }
      const t = nearestTree(p);
      if (!t) { if (!canPlant(p)) return false; plant(p); return true; }
      tree = t;
      state = 'pulley';
      taken = Infinity;
      return true;
    }
    if (state === 'winch') {
      if (flat(wagon.anchor(front, A), W) <= WINCH_MIN) { unwind(); return true; }
      const t = clock();
      crankUntil = Math.min(Math.max(t, crankUntil) + CRANK_TURN, t + CRANK_MAX);
      return true;
    }
    if (state === 'pulley') {
      if (nearTree(p)) { unwind(); return true; }
      if (closestAnchor(p).d < TIE_REACH) { unwindToCarried(); return true; }
      return false;
    }
    return false;
  }

  function hint(actor, p) {
    if (state === 'ground') return flat(p, coil.position) < 1.3 ? 'E: pick up the rope' : '';
    if (holder !== actor) {
      if (helpers.includes(actor)) return 'E: let go of the rope';
      return canJoin(p) ? 'E: pull the rope too' : '';
    }
    if (state === 'carried') return closestAnchor(p).d < TIE_REACH ? 'E: tie the rope to the wagon, to haul it up a slope' : '';
    if (state === 'tied') {
      if (closestAnchor(p).d < TIE_REACH * 0.8) return 'E: untie the rope';
      if (nearestTree(p)) return 'E: loop the rope around the tree, then walk away to haul (2× pull)';
      return canPlant(p) ? 'E: set up the winch here (1.25× pull, the wagon can’t roll back)' : '';
    }
    if (state === 'winch') return flat(wagon.anchor(front, A), W) > WINCH_MIN ? 'E: crank to haul the wagon in, it can’t roll back (3: pack up the winch)' : 'E: pack up the winch';
    if (state === 'pulley') {
      if (nearTree(p)) return 'E: unwind the rope from the tree';
      if (closestAnchor(p).d < TIE_REACH) return 'E: untie the rope';
    }
    return '';
  }

  const holding = (actor) => (state === 'tied' || isTaut()) && holder === actor;
  const helping = (actor) => isTaut() && helpers.includes(actor);

  // Rope lengths are measured from the trunk surface; the turn round the trunk is ignored.
  // Taking in slack as the farmer walks back: the rope stays taut, so hauling starts at once.
  const MIN_P = 0.5;
  function slack(feet, takeIn) {
    const rad = trunkRadius(tree);
    const c = Math.hypot(A.x - tree.x, A.z - tree.z) - rad;
    const p = Math.hypot(feet.x - tree.x, feet.z - tree.z) - rad;
    if (takeIn) taken = Math.min(taken, c + p / ADVANTAGE);
    let maxP = Math.min(ADVANTAGE * (taken - c), MAX_LENGTH - c);
    // Pinned against the trunk: the rope now holds the wagon where it is.
    const pinned = maxP <= MIN_P;
    if (pinned) maxP = MIN_P;
    return { rad, p, maxP, pinned };
  }
  // How hard the farmer hauls: walking away from the tree.
  const away = new THREE.Vector2();
  function haulOf(feet, intent) {
    away.set(feet.x - tree.x, feet.z - tree.z).normalize();
    return intent ? Math.max(0, intent.x * away.x + intent.y * away.y) : 0;
  }
  // The crank turns for a moment after each press of E, until the wagon has come all the way.
  const clock = () => performance.now() / 1000;
  let crankUntil = 0;
  const cranking = () => (clock() < crankUntil && flat(A, W) > WINCH_MIN ? 1 : 0);
  const spot = new THREE.Vector3(), grip = new THREE.Vector3();
  // Both fists side by side along the handle.
  function crankHands() {
    winch.group.updateWorldMatrix(true, true);
    winch.handle.getWorldPosition(grip);
    return [-0.07, 0.07].map((k) => new THREE.Vector3(grip.x + side.x * k, grip.y, grip.z + side.y * k));
  }

  // Run by the holder's own machine while holding the rope (tied or round a tree): moves the farmer
  // back if the rope is stretched, and returns what the animation needs.
  function limitFeet(feet, intent) {
    wagon.anchor(front, A);
    H.set(feet.x, feet.y + HAND_HEIGHT, feet.z);
    if (state === 'tied') {
      // Paying out: the rope only stops the farmer at its full length.
      const d = flat(A, H);
      if (d > MAX_LENGTH) {
        feet.x = A.x + ((feet.x - A.x) / d) * MAX_LENGTH;
        feet.z = A.z + ((feet.z - A.z) / d) * MAX_LENGTH;
      }
      return { taut: d > MAX_LENGTH - 0.05, pull: 0, toward: Math.atan2(A.x - feet.x, A.z - feet.z) };
    }
    if (state === 'winch') {
      // Kept at the crank: letting go of it is putting the winch away (E).
      crankSpot(spot);
      feet.x += (spot.x - feet.x) * 0.35;
      feet.z += (spot.z - feet.z) * 0.35;
      lastHands = crankHands();
      return { taut: true, pull: cranking(), toward: Math.atan2(ahead.x, ahead.y), hands: lastHands, crank: winch.spin.rotation.x };
    }
    treePoints();
    const { rad, p, maxP } = slack(feet, true);
    slackTaken = true;
    if (p > maxP) {
      // Dragged straight towards the tree, staying on their own side of it.
      const k = (maxP + rad) / (p + rad);
      feet.x = tree.x + (feet.x - tree.x) * k;
      feet.z = tree.z + (feet.z - tree.z) * k;
      H.set(feet.x, feet.y + HAND_HEIGHT, feet.z);
      treePoints();
    }
    const hands = handsAt();
    lastHands = hands;
    return { taut: true, pull: haulOf(feet, intent), toward: Math.atan2(TH.x - feet.x, TH.z - feet.z), hands };
  }

  // Run on a helper's own machine: keeps them in their place on the rope behind its holder, and
  // returns what the animation needs (null once they are off it).
  function follow(actor, feet, intent) {
    const i = helpers.indexOf(actor), l = leadLine();
    if (i < 0 || !l) return null;
    const along = Math.min(HELPER_GAP * (i + 1), l.len - 0.6);
    feet.x += (l.x + l.dx * along - feet.x) * 0.35;
    feet.z += (l.z + l.dz * along - feet.z) * 0.35;
    const pull = intent ? Math.max(0, -(intent.x * l.dx + intent.y * l.dz)) : 0;
    const chest = new THREE.Vector3(feet.x, feet.y + HAND_HEIGHT + 0.02, feet.z), dir = new THREE.Vector3(l.dx, 0, l.dz);
    return { taut: true, pull, toward: Math.atan2(l.dx, l.dz), hands: [0.22, 0.42].map((k) => chest.clone().addScaledVector(dir, k)) };
  }

  // Run by the machine that runs the wagon, from the holder's (already limited) pose: sets the rope's
  // force and length limit on the wagon, and returns how hard the holder hauls.
  // others: [{ x, y, sprint, power }], the hauling intents of the helpers on the rope.
  const pullDir = new THREE.Vector2();
  function pullFrom(feet, intent, sprint, power = 1, others = []) {
    if (!isTaut()) return 0;
    wagon.anchor(front, A);
    H.set(feet.x, feet.y + HAND_HEIGHT, feet.z);
    wagon.rope.front = front;
    // The wagon is pulled harder by as much as it comes slower.
    let advantage = 1, pull = 0;
    if (state === 'pulley') {
      treePoints();
      const { rad, pinned } = slack(feet, !slackTaken);
      if (Math.hypot(A.x - tree.x, A.z - tree.z) - rad < ARRIVE) { unwind(); return 0; }
      wagon.rope.limit = pinned ? { x: tree.x, z: tree.z, max: taken - MIN_P / ADVANTAGE + rad } : null;
      pullDir.set(TA.x - A.x, TA.z - A.z).normalize();
      advantage = ADVANTAGE;
      pull = haulOf(feet, intent);
    } else {
      // The ratchet: the rope only ever gets shorter, and holds the wagon at that length.
      taken = Math.min(taken, flat(A, W));
      wagon.rope.limit = { x: W.x, z: W.z, max: taken + 0.05 };
      pullDir.set(W.x - A.x, W.z - A.z).normalize();
      advantage = WINCH_ADVANTAGE;
      pull = cranking();
    }

    let effort = pull * power * (sprint ? 1.25 : 1);
    for (const o of others) effort += Math.max(0, o.x * away.x + o.y * away.y) * o.power * (o.sprint ? 1.25 : 1);
    if (effort > 0) {
      const along = Math.max(0, wagon.velocity().dot(pullDir));
      const speedCap = wagon.ropeSpeedLimit * (sprint ? 1.35 : 1) / advantage;
      const f = PULL_FORCE * advantage * effort * Math.max(0, 1 - along / speedCap);
      wagon.rope.force = { x: pullDir.x * f, z: pullDir.y * f };
    }
    lastPull = effort;
    return pull;
  }

  // Both hands on the rope in front of the chest, along the line to the tree.
  function handsAt() {
    const dir = new THREE.Vector3(TH.x - H.x, TH.y - H.y, TH.z - H.z).normalize();
    return [0.22, 0.42].map((k) => H.clone().addScaledVector(dir, k).add(new THREE.Vector3(0, 0.02, 0)));
  }

  // Clear last frame's rope force before the holder sets a new one.
  function beginFrame() {
    lastPull = 0;
    lastHands = null;
    slackTaken = false;
    // The wagon was teleported (level restart): the turn round the tree no longer matches, and keeping
    // it would drag the farmer to that tree and pin the wagon.
    if (wagon.rope.moved) {
      wagon.rope.moved = false;
      if (isTaut()) unwind();
    }
    wagon.rope.force = null;
    // The winch's ratchet holds even while nobody cranks.
    if (!isTaut()) wagon.rope.limit = null;
  }

  // The holder left: the rope comes off the wagon and lies coiled where they stood.
  function releaseActor(id, p) {
    helpers = helpers.filter((h) => h !== id);
    if (state === 'ground' || holder !== id) return;
    state = 'ground';
    holder = null;
    helpers = [];
    tree = null;
    lastHands = null;
    lastPull = 0;
    coilFrom = (p.y ?? groundHeight(p.x, p.z)) + 0.5;
    coil.position.set(p.x, surfaceHeight(p.x, p.z, coilFrom), p.z);
    wagon.rope.force = null;
    wagon.rope.limit = null;
    syncWorn();
  }

  // Follows the holder's body; on nobody when that actor is not registered (yet).
  function syncWorn() {
    const target = state !== 'ground' ? actors.get(holder) ?? null : null;
    if (target !== wornOn) {
      sash.removeFromParent();
      wornOn = target;
      if (target) target.character.attach(sash);
    }
  }

  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1), seg = new THREE.Vector3();
  // Points along the rope, reused from frame to frame: only the first nPts are this frame's.
  const pts = [];
  let nPts = 0;
  const nextPt = () => pts[nPts++] ??= new THREE.Vector3();
  // Sample a stretch of rope; slack rope sags and lies on the grass.
  function addStretch(a, b, sag, n) {
    for (let i = nPts ? 1 : 0; i <= n; i++) {
      const k = i / n;
      const p = nextPt().copy(a).lerp(b, k);
      p.y -= sag * 4 * k * (1 - k);
      p.y = Math.max(p.y, groundHeight(p.x, p.z) + 0.025);
    }
  }

  // Drawn from the holder's position: nothing in hand when that actor is not registered (yet).
  function update() {
    coil.visible = state === 'ground';
    if (coil.visible) coil.position.y = surfaceHeight(coil.position.x, coil.position.z, coilFrom);
    syncWorn();
    const feet = wornOn?.position;

    nPts = 0;
    used = 0;
    if (feet && state === 'tied') {
      wagon.anchor(front, A);
      H.set(feet.x, feet.y + HAND_HEIGHT, feet.z);
      // Paid-out rope lies slack along the ground, rising to the farmer's hip.
      addStretch(A, sashExit(), Math.max(0.2, flat(A, H) * 0.5), 60);
    } else if (feet && state === 'pulley') {
      wagon.anchor(front, A);
      H.set(feet.x, feet.y + HAND_HEIGHT, feet.z);
      treePoints();
      addStretch(A, TA, 0.03, 50);
      addWrap();
      // Taut to the farmer's hands, then a slack loop back to the coil on the body.
      const [near, far] = lastHands || handsAt();
      addStretch(TH, far, 0.02, 50);
      addStretch(far, near, 0, 2);
      addStretch(near, sashExit(), 0.18, 14);
    } else if (feet && state === 'winch') {
      wagon.anchor(front, A);
      H.copy(W);
      addStretch(A, W, 0.03, 60);
    }
    winch.group.visible = state === 'winch';
    if (winch.group.visible) {
      winch.group.position.set(W.x, W.y - DRUM_HEIGHT, W.z);
      winch.group.rotation.y = Math.atan2(A.x - W.x, A.z - W.z);
      // The drum turns by the rope it has wound in.
      winch.spin.rotation.x = -taken / DRUM_RADIUS;
    }
    // Rope paid out so far.
    if (feet) {
      used = state === 'tied' || state === 'winch' ? Math.min(MAX_LENGTH, flat(A, H))
        : state === 'pulley' ? Math.min(MAX_LENGTH, Math.hypot(A.x - tree.x, A.z - tree.z) + Math.hypot(H.x - tree.x, H.z - tree.z) - trunkRadius(tree)) : 0;
    }
    line.count = Math.min(SEGMENTS, Math.max(0, nPts - 1));
    for (let i = 0; i < line.count; i++) {
      const a = pts[i];
      const len = seg.subVectors(pts[i + 1], a).length();
      q.setFromUnitVectors(up, seg.divideScalar(len || 1));
      m.compose(a, q, s.set(1, 1, len));
      line.setMatrixAt(i, m);
    }
    if (line.count) line.instanceMatrix.needsUpdate = true;
    // Reddens over its last metres.
    mat.color.lerpColors(fresh, spent, state === 'ground' ? 0 : THREE.MathUtils.smoothstep(used, MAX_LENGTH - 6, MAX_LENGTH - 0.5));
    updateRings(feet);
  }

  // The nearest trunks the rope is long enough to go round, for the one who holds it tied.
  const near = [];
  let ringT = 0;
  function updateRings(feet) {
    rings.count = 0;
    if (!feet || holder !== actors.self || state !== 'tied') return;
    near.length = 0;
    for (const t of trees) {
      const d = Math.hypot(feet.x - t.x, feet.z - t.z);
      if (d < 40 && Math.hypot(A.x - t.x, A.z - t.z) > ARRIVE + 2 && Math.hypot(A.x - t.x, A.z - t.z) < MAX_LENGTH - 3) near.push({ t, d });
    }
    near.sort((a, b) => a.d - b.d);
    ringT += 0.05;
    for (const { t } of near.slice(0, RINGS)) {
      const rad = (trunkRadius(t) + 0.12) * (1 + 0.06 * Math.sin(ringT));
      m.compose(s.set(t.x, groundHeight(t.x, t.z) + 0.9, t.z), q.identity(), seg.set(rad, 1, rad));
      rings.setMatrixAt(rings.count++, m);
    }
    ringMat.opacity = 0.55 + 0.3 * Math.sin(ringT);
    rings.instanceMatrix.needsUpdate = true;
  }

  const snapshot = () => ({
    state, holder, front, helpers: [...helpers],
    tree: tree ? trees.indexOf(tree) : null,
    // JSON has no Infinity: null stands for "no slack taken in yet".
    taken: Number.isFinite(taken) ? taken : null,
    coil: { x: coil.position.x, z: coil.position.z, from: Number.isFinite(coilFrom) ? coilFrom : null },
    winch: state === 'winch' ? { x: W.x, z: W.z, crank: Math.max(0, crankUntil - clock()) } : null,
  });

  function applySnapshot(s) {
    state = s.state;
    holder = s.state === 'ground' ? null : s.holder;
    front = s.front;
    tree = s.state === 'pulley' && s.tree !== null ? trees[s.tree] ?? null : null;
    if (state === 'pulley' && !tree) state = 'tied';
    if (state === 'winch') {
      if (Number.isFinite(s.winch?.x) && Number.isFinite(s.winch?.z)) {
        W.set(s.winch.x, groundHeight(s.winch.x, s.winch.z) + DRUM_HEIGHT, s.winch.z);
        crankUntil = clock() + Math.min(CRANK_MAX, Math.max(0, Number(s.winch.crank) || 0));
      } else state = 'tied';
    }
    helpers = isTaut() && Array.isArray(s.helpers) ? s.helpers.filter((id) => typeof id === 'string').slice(0, MAX_HELPERS) : [];
    taken = s.taken ?? Infinity;
    if (state !== 'pulley') lastHands = null;
    coilFrom = Number.isFinite(s.coil.from) ? s.coil.from : Infinity;
    coil.position.set(s.coil.x, surfaceHeight(s.coil.x, s.coil.z, coilFrom), s.coil.z);
    syncWorn();
  }

  return {
    interact, hint, holding, helping, follow, limitFeet, pullFrom, beginFrame, update, releaseActor, snapshot, applySnapshot,
    // Debug: straight into this actor's bag, wherever it lies.
    give: (actor) => { if (state === 'ground') { state = 'carried'; holder = actor; } },
    get holder() { return holder; },
    get state() { return state; },
    // Metres of rope still coiled on this actor, or null when they do not have it.
    remaining: (actor) => (state === 'ground' || holder !== actor ? null : Math.max(0, MAX_LENGTH - used)),
    maxLength: MAX_LENGTH,
    // For helpers: is someone hauling on the rope right now, and is it tied to the front of the wagon.
    get hauling() { return isTaut() && lastPull > 0; },
    get taut() { return isTaut(); },
    get winched() { return state === 'winch'; },
    get helpers() { return helpers; },
    get anchorFront() { return front; },
  };
}
