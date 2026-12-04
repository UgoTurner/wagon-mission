import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../world/geography.js';

// A grey wolf facing +z, feet at y 0: one model per wolf, posed every frame by pose().
// Legs are placed by two-bone IK so the paws stay planted while the body moves over them.

const BODY_Y = 0.6;
const PAW_H = 0.02;
const UP = new THREE.Vector3(0, 1, 0);
const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), ee = new THREE.Euler(), vv = new THREE.Vector3(), ss = new THREE.Vector3();

// parts: [geometry, [x, y, z], [rx, ry, rz]?, [sx, sy, sz]?]
function baked(parts) {
  return mergeGeometries(parts.map(([g, p, r = [0, 0, 0], sc = [1, 1, 1]]) => g.applyMatrix4(m4.compose(vv.set(...p), qq.setFromEuler(ee.set(...r)), ss.set(...sc)))));
}
const bone = (len, rTop, rBot, seg = 10) => new THREE.CylinderGeometry(rTop, rBot, len, seg).translate(0, -len / 2, 0);
const ball = (r, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const damp = THREE.MathUtils.damp;
const wrap01 = (x) => x - Math.floor(x);

function valueNoise(seed) {
  const h = (x, y, z) => {
    let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(seed, 2654435761);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const fx = x - xi, fy = y - yi, fz = z - zi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
      l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
  };
}

// Deep chest, tucked waist, narrow flanks, withers above the rump: a capsule bent into a wolf.
function torsoGeometry(noise) {
  const r = 0.18, half = 0.25;
  const geo = new THREE.CapsuleGeometry(r, half * 2, 12, 24).rotateX(Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i);
    const z = p.getZ(i), t = z / (half + r);
    // Keel of the chest forward, belly tucked up behind the ribs, haunches round at the back.
    if (y < 0) y *= 0.62 + 0.75 * Math.exp(-(((t - 0.42) / 0.3) ** 2)) + 0.22 * Math.exp(-(((t + 0.72) / 0.22) ** 2));
    else y *= 1 + 0.22 * Math.exp(-(((t - 0.45) / 0.28) ** 2)) - 0.08 * Math.exp(-(((t + 0.2) / 0.3) ** 2));
    x *= 0.68 + 0.22 * Math.exp(-(((t - 0.3) / 0.35) ** 2)) + 0.2 * Math.exp(-(((t + 0.68) / 0.25) ** 2)) - 0.08 * Math.exp(-(((t + 0.2) / 0.2) ** 2));
    p.setXYZ(i, x, y + 0.05 * t, z);
  }
  geo.computeVertexNormals();
  return shaggy(geo, noise, 0.014);
}

// Lumpy fur: every vertex pushed out along its normal by a little noise.
function shaggy(geo, noise, amount) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const k = noise(p.getX(i) * 16, p.getY(i) * 16, p.getZ(i) * 16) * amount;
    p.setXYZ(i, p.getX(i) + n.getX(i) * k, p.getY(i) + n.getY(i) * k, p.getZ(i) + n.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
}

// Spiky locks scattered over a surface: they break up the smooth silhouette into a coat.
// pick(p, n) returns [length, lay direction] for a vertex, or null to skip it.
function tufts(source, count, rng, pick, radius = 0.012) {
  const p = source.attributes.position, n = source.attributes.normal, parts = [];
  const pos = new THREE.Vector3(), nor = new THREE.Vector3();
  for (let tries = 0; parts.length < count && tries < count * 8; tries++) {
    const i = Math.floor(rng() * p.count);
    pos.fromBufferAttribute(p, i);
    nor.fromBufferAttribute(n, i);
    const got = pick(pos, nor, rng);
    if (!got) continue;
    const [len, lay] = got;
    const dir = nor.clone().add(lay).normalize();
    const g = new THREE.ConeGeometry(radius * (0.7 + rng() * 0.6), len, 4).translate(0, len / 2, 0);
    g.applyMatrix4(m4.compose(pos.clone().addScaledVector(nor, -0.01), qq.setFromUnitVectors(UP, dir), ss.set(1, 1, 1)));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

const C = (h) => new THREE.Color(h);
const GREY = C('#8d867c'), TAN = C('#a08667'), DARK = C('#2b2724'), CREAM = C('#ddd2bf'), LEGTAN = C('#ad9672'), MUZZLE = C('#7a634c');

// Agouti grey with a dark saddle, pale belly, tan legs and the pale mask round the eyes.
// p and n are in the wolf's rest space, q in the part's own space.
function coat(c, p, n, q, tag, noise) {
  const k = noise(p.x * 5, p.y * 5, p.z * 5);
  c.copy(GREY).lerp(TAN, k * 0.8);
  const furred = (tag === 'leg' && p.y > 0.4) || tag === 'body' || tag === 'neck' || tag === 'tail' || tag === 'head';
  if (tag === 'leg' || tag === 'paw') {
    c.lerp(LEGTAN, 0.65 * smooth(0.52, 0.32, p.y));
    if (tag === 'leg' && n.z > 0.45 && q.front) c.lerp(DARK, 0.4);
    if (tag === 'paw') c.multiplyScalar(0.8);
  }
  if (furred) {
    const saddle = smooth(0.1, 0.7, n.y * 0.6 + (p.y - 0.62) * 3 + (k - 0.5) * 0.6);
    c.lerp(DARK, saddle * 0.85);
    c.lerp(CREAM, smooth(-0.1, -0.6, n.y) * 0.8);
  }
  if (tag === 'head') {
    if (q.z > 0.07 && q.y > -0.035) c.lerp(MUZZLE, 0.7);
    if ((q.y < -0.04 && q.z < 0.17) || (Math.abs(q.x) > 0.06 && q.y < 0.0)) c.lerp(CREAM, 0.8);
    if (q.z > 0.04 && q.y > 0.04) c.lerp(DARK, 0.6);
  }
  if (tag === 'ear') c.lerp(DARK, 0.55);
  if (tag === 'tip') c.lerp(DARK, smooth(-0.04, -0.12, q.z) * 0.9);
  c.multiplyScalar(0.8 + 0.4 * noise(p.x * 34, p.y * 34, p.z * 9));
}

// Bakes vertex colours from the rest pose (call once the model is assembled, everything at rest).
function paint(root, noise) {
  root.updateMatrixWorld(true);
  const nm = new THREE.Matrix3(), p = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Vector3(), c = new THREE.Color();
  root.traverse((m) => {
    if (!m.isMesh || !m.userData.tag) return;
    const g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal;
    const col = new Float32Array(pos.count * 3);
    nm.getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      q.fromBufferAttribute(pos, i).applyMatrix4(m.matrix);
      q.front = m.userData.front;
      p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      coat(c, p, n, q, m.userData.tag, noise);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  });
}

// Two bones of lengths a and b from the joint to (y, z) (y up, z forward), as rotation.x angles:
// the first bone's absolute angle and the second's. knee > 0 bends the joint forward.
function reach(y, z, a, b, knee) {
  const d = Math.min(a + b - 1e-3, Math.max(Math.abs(a - b) + 1e-3, Math.hypot(y, z)));
  const at = Math.atan2(-z, -y);
  const beta = Math.acos(Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))));
  const delta = Math.acos(Math.min(1, Math.max(-1, (b * b + d * d - a * a) / (2 * b * d))));
  return knee > 0 ? [at - beta, at + delta] : [at + beta, at - delta];
}

// Legs in order left fore, right fore, left hind, right hind. The fore elbow folds back, the hind
// knee forward; meta is the pastern / hock angle at rest, flex how far it folds in the swing.
const LEGS = [
  { x: 0.085, y: -0.02, z: 0.27, front: true, a: 0.23, b: 0.27, c: 0.09, meta: -0.2, flex: 1.5, footZ: 0.3 },
  { x: -0.085, y: -0.02, z: 0.27, front: true, a: 0.23, b: 0.27, c: 0.09, meta: -0.2, flex: 1.5, footZ: 0.3 },
  { x: 0.095, y: 0, z: -0.3, front: false, a: 0.24, b: 0.26, c: 0.15, meta: -0.3, flex: 0.8, footZ: -0.28 },
  { x: -0.095, y: 0, z: -0.3, front: false, a: 0.24, b: 0.26, c: 0.15, meta: -0.3, flex: 0.8, footZ: -0.28 },
];
// Phase offset of each leg per gait: walk (lateral sequence), trot (diagonal pairs), rotary gallop.
const GAITS = { walk: [0.25, 0.75, 0, 0.5], trot: [0, 0.5, 0.5, 0], gallop: [0.55, 0.45, 0, 0.1] };

export function wolfMaterials() {
  // Their emissive rises with the dark (see glow() in wolf.js): without a torch the night would swallow them.
  const fur = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, emissive: '#b9b4ad', emissiveIntensity: 0 });
  return {
    fur,
    dark: new THREE.MeshStandardMaterial({ color: '#141110', roughness: 0.45, emissive: '#6e6862', emissiveIntensity: 0 }),
    teeth: new THREE.MeshStandardMaterial({ color: '#efe6cf', roughness: 0.35 }),
    mouth: new THREE.MeshStandardMaterial({ color: '#6b1717', roughness: 0.5 }),
    iris: new THREE.MeshBasicMaterial({ color: '#ff3b12', toneMapped: false, fog: false }),
  };
}

export function createWolfModel(mats, eyeGlow, seed = 1) {
  const rng = mulberry32(seed);
  const noise = valueNoise(seed);
  const mesh = (geo, mat, parent, tag, extra) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    if (tag) Object.assign(m.userData, { tag, ...extra });
    parent.add(m);
    return m;
  };

  const root = new THREE.Group();
  const lean = new THREE.Group();
  root.add(lean);
  const body = new THREE.Group();
  body.position.y = BODY_Y;
  lean.add(body);

  const torsoGeo = torsoGeometry(noise);
  const torso = mesh(torsoGeo, mats.fur, body, 'body');
  // Hackles: the long hair over the shoulders and neck, raised when the wolf means harm.
  const mane = new THREE.Group();
  mane.position.set(0, 0.1, 0.2);
  body.add(mane);
  const maneGeo = tufts(torsoGeo, 140, rng, (p, n) => (p.z > -0.05 && p.y > -0.02 && n.y > -0.2 ? [0.035 + 0.04 * smooth(0.0, 0.3, p.z), new THREE.Vector3(0, 0.3, -2.2)] : null), 0.012)
    .translate(0, -0.1, -0.2);
  mesh(maneGeo, mats.fur, mane, 'body');
  mesh(tufts(torsoGeo, 160, rng, (p, n) => (n.y > -0.5 ? [0.028, new THREE.Vector3(0, -0.3, -2.5)] : n.y < -0.6 && p.z > -0.05 ? [0.045, new THREE.Vector3(0, -0.8, -1)] : null)), mats.fur, body, 'body');

  // Neck and head.
  const neck = new THREE.Group();
  neck.position.set(0, 0.06, 0.3);
  body.add(neck);
  const neckGeo = shaggy(new THREE.CapsuleGeometry(0.115, 0.16, 6, 14).rotateX(Math.PI / 2).scale(0.85, 1.1, 1).rotateX(-0.6).translate(0, 0.06, 0.09), noise, 0.012);
  mesh(neckGeo, mats.fur, neck, 'neck');
  mesh(tufts(neckGeo, 110, rng, (p, n) => (n.z < 0.6 ? [0.055, new THREE.Vector3(0, -0.4, -2)] : null), 0.016), mats.fur, neck, 'neck');

  const head = new THREE.Group();
  head.position.set(0, 0.15, 0.2);
  head.scale.setScalar(1.25);
  neck.add(head);
  const skull = baked([
    [ball(0.1, 16, 12), [0, 0, 0], [0, 0, 0], [0.95, 0.82, 1.05]],
    [ball(0.065), [0, 0.0, 0.075], [0, 0, 0], [0.95, 0.8, 1.2]],
    [new THREE.CylinderGeometry(0.033, 0.06, 0.2, 14).rotateX(Math.PI / 2), [0, -0.035, 0.16], [0, 0, 0], [1, 0.78, 1]],
    ...[-1, 1].flatMap((s) => [
      // Cheek ruff and the frowning brow that gives the stare its menace.
      [ball(0.07), [s * 0.065, -0.03, -0.015], [0, 0, 0], [0.8, 1, 1]],
      [ball(0.022), [s * 0.042, 0.05, 0.08], [0, 0, s * 0.4], [1.5, 0.45, 0.8]],
    ]),
  ]);
  mesh(shaggy(skull, noise, 0.006), mats.fur, head, 'head');
  mesh(tufts(skull, 60, rng, (p, n) => (p.z < 0.02 && Math.abs(n.x) > 0.4 ? [0.045, new THREE.Vector3(Math.sign(n.x) * 0.4, -0.5, -1.6)] : null), 0.014), mats.fur, head, 'head');
  mesh(baked([
    [ball(0.02), [0, -0.016, 0.255], [0, 0, 0], [1.2, 0.8, 0.9]],
    // Black lip line along both sides of the upper jaw.
    ...[-1, 1].map((s) => [new THREE.CylinderGeometry(0.006, 0.006, 0.15, 6).rotateX(Math.PI / 2), [s * 0.034, -0.062, 0.165], [0, s * -0.12, 0]]),
  ]), mats.dark, head);
  // Upper fangs and incisors, bared when the lips draw back.
  mesh(baked([
    ...[-1, 1].map((s) => [new THREE.ConeGeometry(0.008, 0.04, 6).rotateX(Math.PI), [s * 0.026, -0.075, 0.215]]),
    ...[-1, 1].map((s) => [new THREE.ConeGeometry(0.006, 0.022, 5).rotateX(Math.PI), [s * 0.034, -0.07, 0.17]]),
    [new THREE.BoxGeometry(0.035, 0.012, 0.01), [0, -0.064, 0.245]],
  ]), mats.teeth, head);
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.06, 0.03);
  head.add(jaw);
  mesh(baked([[new THREE.CylinderGeometry(0.024, 0.05, 0.19, 12).rotateX(Math.PI / 2), [0, -0.012, 0.105], [0, 0, 0], [1, 0.55, 1]]]), mats.fur, jaw, 'head');
  mesh(baked([[ball(0.04), [0, 0.0, 0.12], [0, 0, 0], [0.75, 0.25, 1.9]]]), mats.mouth, jaw);
  mesh(baked([
    ...[-1, 1].map((s) => [new THREE.ConeGeometry(0.007, 0.032, 6), [s * 0.022, 0.012, 0.2]]),
    ...[-1, 1].map((s) => [new THREE.ConeGeometry(0.005, 0.018, 5), [s * 0.028, 0.008, 0.15]]),
  ]), mats.teeth, jaw);

  const ears = [-1, 1].map((s) => {
    const ear = new THREE.Group();
    ear.position.set(s * 0.055, 0.065, -0.025);
    ear.rotation.z = -s * 0.3;
    head.add(ear);
    mesh(new THREE.ConeGeometry(0.045, 0.12, 6).translate(0, 0.06, 0).scale(1, 1, 0.45), mats.fur, ear, 'ear');
    return ear;
  });
  for (const s of [-1, 1]) {
    const iris = mesh(ball(0.016, 10, 8), mats.iris, head);
    iris.position.set(s * 0.048, 0.035, 0.088);
    iris.scale.set(1.1, 0.55, 0.6);
    iris.rotation.set(0, s * 0.5, s * 0.35);
    iris.castShadow = false;
    // Additive and unfogged: two red points that read in the dark from far off.
    const glow = new THREE.Sprite(eyeGlow);
    glow.position.set(s * 0.05, 0.035, 0.1);
    glow.scale.setScalar(0.17);
    head.add(glow);
  }

  // Tail: three bushy segments, black-tipped.
  const tail = [];
  let parent = body;
  for (const [i, r] of [0.05, 0.075, 0.068].entries()) {
    const seg = new THREE.Group();
    seg.position.set(0, i ? 0 : 0.07, i ? -0.15 : -0.43);
    parent.add(seg);
    const g = shaggy(ball(1, 12, 9).scale(r * 0.95, r, 0.1).translate(0, 0, -0.08), noise, 0.012);
    mesh(g, mats.fur, seg, i === 2 ? 'tip' : 'tail');
    mesh(tufts(g, 30, rng, () => [0.045, new THREE.Vector3(0, 0, -2.5)], 0.016), mats.fur, seg, i === 2 ? 'tip' : 'tail');
    tail.push(seg);
    parent = seg;
  }

  const legs = LEGS.map((L, i) => {
    const hip = new THREE.Group(), knee = new THREE.Group(), ankle = new THREE.Group(), paw = new THREE.Group();
    hip.position.set(L.x, BODY_Y + L.y, L.z);
    lean.add(hip);
    knee.position.y = -L.a;
    ankle.position.y = -L.b;
    paw.position.y = -L.c;
    hip.add(knee); knee.add(ankle); ankle.add(paw);
    const extra = { front: L.front };
    const upper = L.front
      ? baked([[bone(L.a, 0.075, 0.045), [0, 0, 0]], [ball(0.075), [0, 0, 0]], [ball(0.045), [0, -L.a, 0]]])
      : baked([[bone(L.a, 0.1, 0.05), [0, 0, 0]], [ball(0.1), [0, 0, 0.01], [0, 0, 0], [0.9, 1.15, 1.2]], [ball(0.05), [0, -L.a, 0]]]);
    mesh(shaggy(upper, noise, 0.008), mats.fur, hip, 'leg', extra);
    mesh(baked([[bone(L.b, L.front ? 0.04 : 0.048, 0.026), [0, 0, 0]], [ball(0.026), [0, -L.b, 0]]]), mats.fur, knee, 'leg', extra);
    mesh(bone(L.c, 0.026, 0.024, 8), mats.fur, ankle, 'leg', extra);
    mesh(baked([
      [ball(0.04), [0, -0.002, 0.02], [0, 0, 0], [0.85, 0.5, 1.25]],
      ...[-0.028, -0.01, 0.01, 0.028].map((x) => [ball(0.015, 8, 6), [x, -0.008, 0.058 - Math.abs(x) * 0.5]]),
    ]), mats.fur, paw, 'paw');
    mesh(baked([-0.028, -0.01, 0.01, 0.028].map((x) => [new THREE.ConeGeometry(0.005, 0.016, 5).rotateX(Math.PI / 2 + 0.5), [x, -0.012, 0.074 - Math.abs(x) * 0.5]])), mats.dark, paw);
    return { ...L, hip, knee, ankle, paw, offset: GAITS.trot[i] };
  });

  paint(root, noise);

  let speed = 0, phase = rng(), time = rng() * 10, stalk = 0, roll = 0, snarl = 0, earBack = 0, slope = 0;
  const neckAim = { x: 0.2, y: 0 }, tailAim = { x: -1 };

  // speed in m/s; turn: yaw rate (rad/s); look: angle to the prey relative to the heading;
  // close: a farmer near enough to stalk; ground: slope pitch (rad, nose up > 0).
  function pose(dt, { speed: target = 0, turn = 0, state = 'prowl', look = 0, close = false, ground = 0 } = {}) {
    time += dt;
    speed = damp(speed, target, 6, dt);
    const s = speed;
    const g = smooth(4.2, 5.8, s), tr = smooth(1.2, 2.2, s) * (1 - g), wk = 1 - g - tr;
    const duty = wk * 0.62 + tr * 0.5 + g * 0.38;
    const freq = Math.min(4.2, 1 + s * 0.42);
    phase = wrap01(phase + freq * dt * Math.min(1, s / 0.3));
    // Ground covered during the stance: the paws keep still under a moving body.
    const stride = (s * duty) / freq;
    const lift = (wk * 0.06 + tr * 0.1 + g * 0.15) * Math.min(1, s / 0.6);
    const ph = phase * Math.PI * 2;
    const lunge = state === 'lunge', flee = state === 'flee';
    stalk = damp(stalk, state === 'prowl' && close ? 1 : 0, 3, dt);
    snarl = damp(snarl, lunge ? 1 : stalk * 0.45, 8, dt);
    earBack = damp(earBack, lunge || flee ? 1 : 0, 8, dt);

    legs.forEach((L, i) => {
      // Offsets blend round the cycle (shortest way) so a change of gait does not snap the legs.
      const target = g > 0.5 ? GAITS.gallop[i] : tr > wk ? GAITS.trot[i] : GAITS.walk[i];
      const d = wrap01(target - L.offset + 0.5) - 0.5;
      L.offset = wrap01(L.offset + d * Math.min(1, dt * 4));
    });

    const bob = tr * 0.016 * Math.cos(2 * ph) + g * 0.035 * Math.sin(ph) - stalk * 0.07 - (lunge ? 0.02 : 0);
    const pitch = g * 0.1 * Math.sin(ph + 0.8) + stalk * 0.05;
    const stretch = 1 + g * 0.06 * Math.sin(ph + 2.4);
    body.position.y = BODY_Y + bob;
    body.rotation.x = pitch;
    body.scale.z = stretch;
    roll = damp(roll, Math.max(-0.25, Math.min(0.25, -turn * s * 0.05)), 5, dt);
    slope = damp(slope, ground, 6, dt);
    lean.rotation.set(-slope, 0, roll);

    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    legs.forEach((L) => {
      const lp = wrap01(phase + L.offset);
      let fz, fy = 0, curl = 0;
      if (lp < duty) fz = stride * (0.5 - lp / duty);
      else {
        const t = (lp - duty) / (1 - duty), e = t * t * (3 - 2 * t);
        fz = stride * (-0.5 + e);
        fy = lift * Math.sin(Math.PI * t);
        curl = Math.sin(Math.PI * t) * Math.min(1, s / 0.6);
      }
      // Stalking: forepaws reach out low in front, the body hangs between the shoulders.
      const reachOut = L.front ? stalk * 0.06 : 0;
      const metaAbs = L.meta + curl * L.flex;
      const pawY = PAW_H + fy, pawZ = L.footZ + fz + reachOut;
      const ankY = pawY + L.c * Math.cos(metaAbs), ankZ = pawZ + L.c * Math.sin(metaAbs);
      const lz = L.z * stretch;
      const hy = BODY_Y + bob + L.y * cp - lz * sp, hz = L.y * sp + lz * cp;
      const [u, l] = reach(ankY - hy, ankZ - hz, L.a, L.b, L.front ? -1 : 1);
      L.hip.position.set(L.x, hy, hz);
      L.hip.rotation.x = u;
      L.knee.rotation.x = l - u;
      L.ankle.rotation.x = metaAbs - l;
      L.paw.rotation.x = curl * 0.7 - metaAbs;
    });

    // Head low and level in the stalk, stretched out in a lunge, turned toward the prey.
    neckAim.x = damp(neckAim.x, lunge ? 0.4 : flee ? 0.35 : 0.15 + stalk * 0.45 + g * 0.15, 5, dt);
    neckAim.y = damp(neckAim.y, Math.max(-1, Math.min(1, flee ? 0 : look)) * 0.55, 4, dt);
    neck.rotation.set(neckAim.x - pitch * 0.6, neckAim.y, 0);
    head.rotation.set(-neckAim.x * 0.75 + tr * 0.03 * Math.sin(2 * ph) - snarl * 0.08, neckAim.y * 0.6, 0);
    jaw.rotation.x = lunge ? 0.3 + 0.25 * Math.max(0, Math.sin(time * 13)) : snarl * 0.14 + g * 0.12 + 0.02 * Math.sin(time * 3);
    ears.forEach((e) => { e.rotation.x = -0.15 - earBack * 0.95 + stalk * 0.2; });
    mane.scale.set(1, 1 + snarl * 0.2, 1 + snarl * 0.08);

    // Tail carried low, straight out at the gallop, tucked when running off.
    tailAim.x = damp(tailAim.x, flee ? -1.9 : lunge ? -0.5 : -1.05 + g * 0.45 - stalk * 0.2, 4, dt);
    tail[0].rotation.set(tailAim.x, Math.sin(time * 2.1) * 0.12 + g * 0.18 * Math.sin(ph), 0);
    tail[1].rotation.set(flee ? 0.3 : -0.15, Math.sin(time * 2.1 - 0.8) * 0.14, 0);
    tail[2].rotation.set(flee ? 0.3 : -0.12, Math.sin(time * 2.1 - 1.6) * 0.16, 0);

    // Breathing: the chest heaves harder after running.
    const breath = 1 + Math.sin(time * (2 + s * 0.6)) * (0.012 + s * 0.003);
    torso.scale.set(breath, breath, 1);
  }

  root.visible = false;
  return { root, pose };
}
