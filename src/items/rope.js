import * as THREE from 'three';
import { groundHeight, surfaceHeight } from '../world/geography.js';

const MAX_LENGTH = 35;
// Pull of one farmer on the rope; going round a tree doubles it at the wagon (and halves its speed).
const PULL_FORCE = 300;
const ADVANTAGE = 2;
const HAND_HEIGHT = 0.55;
const TIE_REACH = 2;
const TREE_REACH = 1.4;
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

// The rope item and its three uses: pick it up, tie it to the wagon (it pays out behind the farmer),
// then pass it round a tree and walk away from the tree to haul the wagon towards it.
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

  let state = 'ground';
  let holder = null, wornOn = null;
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
  const unwind = () => { state = 'tied'; tree = null; lastHands = null; };
  const unwindToCarried = () => { state = 'carried'; tree = null; lastHands = null; };

  // E: pick it up, then tie, wind or untie it. Returns true when the rope used the key press. Only its holder can.
  function interact(actor, p) {
    if (state === 'ground') {
      if (flat(p, coil.position) > 1.3) return false;
      state = 'carried';
      holder = actor;
      return true;
    }
    if (holder !== actor) return false;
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
      if (!t) return false;
      tree = t;
      state = 'pulley';
      taken = Infinity;
      return true;
    }
    if (state === 'pulley') {
      if (Math.hypot(p.x - tree.x, p.z - tree.z) - tree.r < TREE_REACH + 0.6) { unwind(); return true; }
      if (closestAnchor(p).d < TIE_REACH) { unwindToCarried(); return true; }
      return false;
    }
    return false;
  }

  function hint(actor, p) {
    if (state === 'ground') return flat(p, coil.position) < 1.3 ? 'E : ramasser la corde' : '';
    if (holder !== actor) return '';
    if (state === 'carried') return closestAnchor(p).d < TIE_REACH ? 'E : attacher la corde au chariot' : '';
    if (state === 'tied') {
      if (closestAnchor(p).d < TIE_REACH * 0.8) return 'E : détacher la corde';
      return nearestTree(p) ? 'E : passer la corde autour de l’arbre' : '';
    }
    if (state === 'pulley') {
      if (Math.hypot(p.x - tree.x, p.z - tree.z) - tree.r < TREE_REACH + 0.6) return 'E : dérouler la corde de l’arbre';
      if (closestAnchor(p).d < TIE_REACH) return 'E : détacher la corde';
    }
    return '';
  }

  const holding = (actor) => (state === 'tied' || state === 'pulley') && holder === actor;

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
  function haulOf(feet, intent) {
    if (!intent) return 0;
    const away = new THREE.Vector2(feet.x - tree.x, feet.z - tree.z).normalize();
    return Math.max(0, intent.x * away.x + intent.y * away.y);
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

  // Run by the machine that runs the wagon, from the holder's (already limited) pose: sets the rope's
  // force and length limit on the wagon, and returns how hard the holder hauls.
  function pullFrom(feet, intent, sprint, power = 1) {
    if (state !== 'pulley') return 0;
    wagon.anchor(front, A);
    H.set(feet.x, feet.y + HAND_HEIGHT, feet.z);
    treePoints();
    const { rad, pinned } = slack(feet, !slackTaken);
    wagon.rope.front = front;
    wagon.rope.limit = pinned ? { x: tree.x, z: tree.z, max: taken - MIN_P / ADVANTAGE + rad } : null;

    // Hauling: walking away from the tree pulls the wagon towards it, twice as hard, half as fast.
    const pull = haulOf(feet, intent);
    if (pull > 0) {
      const toTree = new THREE.Vector2(TA.x - A.x, TA.z - A.z).normalize();
      const along = Math.max(0, wagon.velocity().dot(toTree));
      const speedCap = wagon.ropeSpeedLimit * (sprint ? 1.35 : 1) / ADVANTAGE;
      const f = PULL_FORCE * power * (sprint ? 1.25 : 1) * ADVANTAGE * pull * Math.max(0, 1 - along / speedCap);
      wagon.rope.force = { x: toTree.x * f, z: toTree.y * f };
    }
    lastPull = pull;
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
      if (state === 'pulley') unwind();
    }
    wagon.rope.force = null;
    if (state !== 'pulley') wagon.rope.limit = null;
  }

  // G, whatever the rope is tied to: it comes off the wagon and the tree and lies coiled at the farmer's
  // feet. Walking back past the tree to untie it at the wagon is not possible while the rope holds.
  function drop(actor, p) {
    if (state === 'ground' || holder !== actor) return false;
    releaseActor(actor, p);
    return true;
  }

  // The holder left: the rope comes off the wagon and lies coiled where they stood.
  function releaseActor(id, p) {
    if (state === 'ground' || holder !== id) return;
    state = 'ground';
    holder = null;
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
    }
    // Rope paid out so far.
    if (feet) {
      used = state === 'tied' ? Math.min(MAX_LENGTH, flat(A, H))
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
  }

  const snapshot = () => ({
    state, holder, front,
    tree: tree ? trees.indexOf(tree) : null,
    // JSON has no Infinity: null stands for "no slack taken in yet".
    taken: Number.isFinite(taken) ? taken : null,
    coil: { x: coil.position.x, z: coil.position.z, from: Number.isFinite(coilFrom) ? coilFrom : null },
  });

  function applySnapshot(s) {
    state = s.state;
    holder = s.state === 'ground' ? null : s.holder;
    front = s.front;
    tree = s.state === 'pulley' && s.tree !== null ? trees[s.tree] ?? null : null;
    if (state === 'pulley' && !tree) state = 'tied';
    taken = s.taken ?? Infinity;
    if (state !== 'pulley') lastHands = null;
    coilFrom = Number.isFinite(s.coil.from) ? s.coil.from : Infinity;
    coil.position.set(s.coil.x, surfaceHeight(s.coil.x, s.coil.z, coilFrom), s.coil.z);
    syncWorn();
  }

  return {
    interact, drop, hint, holding, limitFeet, pullFrom, beginFrame, update, releaseActor, snapshot, applySnapshot,
    get holder() { return holder; },
    get state() { return state; },
    // Metres of rope still coiled on this actor, or null when they do not have it.
    remaining: (actor) => (state === 'ground' || holder !== actor ? null : Math.max(0, MAX_LENGTH - used)),
    maxLength: MAX_LENGTH,
    // For helpers: is someone hauling on the rope right now, and is it tied to the front of the wagon.
    get hauling() { return state === 'pulley' && lastPull > 0; },
    get anchorFront() { return front; },
  };
}
