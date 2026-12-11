import * as THREE from 'three';
import { dropSmallShadows } from '../core/shadows.js';
import { mulberry32, surfaceHeight, roughness, aridGround, rockyGround, WATER_LEVEL } from '../world/geography.js';
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js';
import { mergeVertices, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const rng = mulberry32(99);

// Braided straw: rows of chevron plaits, each strand with its own highlight and shadow.
function strawHatTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#d9b456';
  g.fillRect(0, 0, 128, 128);
  const row = 16;
  for (let y = 0; y < 128; y += row) {
    for (let x = -8; x < 136; x += 6) {
      for (const dir of [-1, 1]) {
        const tone = 200 + rng() * 45;
        g.strokeStyle = `rgb(${tone}, ${tone * 0.8}, ${tone * 0.38})`;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(x, y + row / 2);
        g.lineTo(x + dir * 5 + 4, y + (dir < 0 ? 1 : row - 1));
        g.stroke();
        g.strokeStyle = 'rgba(255, 245, 200, 0.35)';
        g.lineWidth = 1;
        g.stroke();
      }
    }
    // Shadowed groove between plaited rows.
    g.fillStyle = 'rgba(110, 70, 20, 0.45)';
    g.fillRect(0, y, 128, 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function createHat(ribbonColor = '#c8452f') {
  const strawMap = strawHatTexture();
  const brimMap = strawMap.clone();
  brimMap.repeat.set(28, 5);
  brimMap.needsUpdate = true;
  const crownMap = strawMap.clone();
  crownMap.repeat.set(14, 2.5);
  crownMap.needsUpdate = true;
  // Vertex colours darken the underside of the brim and the inside of the crown.
  const brimMat = new THREE.MeshStandardMaterial({ map: brimMap, vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
  const straw = new THREE.MeshStandardMaterial({ map: crownMap, roughness: 0.92 });
  const ribbon = new THREE.MeshStandardMaterial({ color: ribbonColor, roughness: 0.65 });
  const ribbonDark = new THREE.MeshStandardMaterial({ color: '#8f2a1c', roughness: 0.7 });
  const hat = new THREE.Group();

  // Wide brim with a slightly wavy, upturned edge.
  const edgeY = (t) => 0.012 * Math.sin(t * Math.PI) + Math.pow(t, 3) * 0.05;
  const wave = (a, r) => Math.sin(a * 5) * 0.012 * Math.max(0, r - 0.25) / 0.17 + Math.sin(a * 2 + 1) * 0.008 * Math.max(0, r - 0.2) / 0.22;
  const brimPts = [];
  for (let i = 0; i <= 10; i++) brimPts.push(new THREE.Vector2(0.15 + (i / 10) * 0.27, edgeY(i / 10)));
  for (let i = 10; i >= 0; i--) brimPts.push(new THREE.Vector2(0.15 + (i / 10) * 0.27, -0.012 + Math.pow(i / 10, 3) * 0.05));
  const brimGeo = new THREE.LatheGeometry(brimPts, 64);
  const p = brimGeo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const half = p.count / 2;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), r = Math.hypot(p.getX(i), p.getZ(i));
    p.setY(i, p.getY(i) + wave(a, r));
    // Lathe vertices run along the profile per segment: the second half of each profile is the underside.
    const under = (i % brimPts.length) > 10 ? 0.62 : 1;
    colors.set([under, under * 0.97, under * 0.92], i * 3);
  }
  brimGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  brimGeo.computeVertexNormals();
  hat.add(new THREE.Mesh(brimGeo, brimMat));

  // Rolled, slightly darker binding along the brim edge, with loose straws poking out.
  const edge = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    edge.push(new THREE.Vector3(Math.cos(a) * 0.421, edgeY(1) - 0.006 + wave(a, 0.42), Math.sin(a) * 0.421));
  }
  const bindingMap = strawMap.clone();
  bindingMap.repeat.set(60, 0.5);
  bindingMap.needsUpdate = true;
  hat.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 192, 0.009, 6, true),
    new THREE.MeshStandardMaterial({ map: bindingMap, color: '#d8c49a', roughness: 0.95 })));
  const strandMat = new THREE.MeshStandardMaterial({ color: '#e3c26a', roughness: 0.9 });
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2, len = 0.02 + rng() * 0.045;
    const strand = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0022, len, 3), strandMat);
    strand.geometry.translate(0, len / 2, 0);
    strand.position.set(Math.cos(a) * 0.415, edgeY(1) - 0.005 + wave(a, 0.42), Math.sin(a) * 0.415);
    // Point outwards along the brim, a little ragged.
    strand.lookAt(strand.position.clone().multiplyScalar(2).add(new THREE.Vector3(rng() - 0.5, (rng() - 0.3) * 0.6, rng() - 0.5).multiplyScalar(0.3)));
    strand.rotateX(Math.PI / 2);
    hat.add(strand);
  }

  // Crown with a pinched, dented top.
  const crownPts = [
    new THREE.Vector2(0.165, 0), new THREE.Vector2(0.17, 0.06), new THREE.Vector2(0.168, 0.12), new THREE.Vector2(0.158, 0.16),
    new THREE.Vector2(0.135, 0.186), new THREE.Vector2(0.09, 0.196), new THREE.Vector2(0.04, 0.19), new THREE.Vector2(0, 0.188),
  ];
  const crownGeo = new THREE.LatheGeometry(crownPts, 48);
  const cp = crownGeo.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i);
    const top = Math.max(0, (y - 0.12) / 0.076);
    // Centre crease front to back, and two finger pinches at the front.
    let dy = -0.035 * Math.exp(-((x / 0.05) ** 2)) * top;
    dy -= 0.02 * Math.exp(-(((Math.abs(x) - 0.08) / 0.04) ** 2) - (((z - 0.11) / 0.05) ** 2)) * top;
    cp.setY(i, y + dy);
  }
  crownGeo.computeVertexNormals();
  hat.add(new THREE.Mesh(crownGeo, straw));

  // Ribbon band with darker edges, and a proper bow: knot, two loops, two notched tails.
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.045, 40, 1, true), ribbon);
  band.position.y = 0.035;
  hat.add(band);
  for (const y of [0.013, 0.057]) {
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.1725, 0.003, 4, 48), ribbonDark);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = y;
    hat.add(lip);
  }
  const bow = new THREE.Group();
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), ribbon);
  knot.scale.set(1, 1.2, 0.7);
  bow.add(knot);
  for (const s of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.009, 6, 16), ribbon);
    loop.scale.set(1.25, 0.75, 0.6);
    loop.position.set(s * 0.034, 0.004, 0);
    loop.rotation.z = s * 0.25;
    bow.add(loop);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.06, 0.004), ribbon);
    tail.geometry.translate(0, -0.03, 0);
    tail.rotation.z = s * 0.35;
    tail.position.set(s * 0.006, -0.008, -0.004);
    bow.add(tail);
  }
  const bowAngle = Math.atan2(0.15, 0.085);
  bow.position.set(Math.sin(bowAngle) * 0.18, 0.036, Math.cos(bowAngle) * 0.18);
  bow.rotation.y = bowAngle;
  hat.add(bow);

  // A daisy tucked into the band next to the bow.
  const daisy = new THREE.Group();
  const petalMat = new THREE.MeshStandardMaterial({ color: '#fbf8ef', roughness: 0.6 });
  for (let i = 0; i < 10; i++) {
    const petal = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), petalMat);
    petal.scale.set(0.45, 1.6, 0.25);
    const a = (i / 10) * Math.PI * 2;
    petal.position.set(Math.sin(a) * 0.018, Math.cos(a) * 0.018, 0);
    petal.rotation.z = -a;
    daisy.add(petal);
  }
  const heart = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), new THREE.MeshStandardMaterial({ color: '#f2b81c', roughness: 0.7 }));
  heart.scale.z = 0.6;
  heart.position.z = 0.004;
  daisy.add(heart);
  const daisyAngle = bowAngle - 0.42;
  daisy.position.set(Math.sin(daisyAngle) * 0.178, 0.05, Math.cos(daisyAngle) * 0.178);
  daisy.rotation.set(0, daisyAngle, 0.4);
  hat.add(daisy);

  hat.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  hat.userData.ribbon = ribbon;
  return hat;
}

// --- Body shape as a signed distance field: dome and legs are one continuous surface. ---
const clamp01 = (v) => Math.min(1, Math.max(0, v));
function sdEllipsoid(x, y, z, rx, ry, rz) {
  const k0 = Math.hypot(x / rx, y / ry, z / rz);
  const k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return (k0 * (k0 - 1)) / k1;
}
function sdRoundBox(x, y, z, bx, by, bz, r) {
  const qx = Math.abs(x) - bx, qy = Math.abs(y) - by, qz = Math.abs(z) - bz;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
const smax = (a, b, k) => -smin(-a, -b, k);

// Swayback: chest and shoulders pushed back, head held up only slightly forward of them.
// The head is held back a little over the chest (the last term) rather than jutting forward.
const bendT = (y) => Math.min(1, Math.max(0, (y - 0.45) / 0.8));
const bend = (y) => {
  const t = bendT(y);
  return -0.07 * Math.sin(Math.PI * 0.8 * t) + 0.01 * t * t - 0.042 * THREE.MathUtils.smoothstep(t, 0.55, 1);
};
// Same curve for the fur shader.
const BEND_GLSL = `float bendAt(float y) {
  float t = clamp((y - 0.45) / 0.8, 0.0, 1.0);
  return -0.07 * sin(3.14159 * 0.8 * t) + 0.01 * t * t - 0.042 * smoothstep(0.55, 1.0, t);
}`;

// Figures: the farmer's round belly, or the women's slimmer belly and a bust. Everything shaped on
// the body (torso, clothes, details laid on its surface) is built for one figure at a time.
const BODIES = { m: { belly: 1, bust: 0, chin: 0 }, f: { belly: 0.2, bust: 1, chin: 1 } };
let figure = BODIES.m;
function withBody(body, fn) {
  const prev = figure;
  figure = BODIES[body];
  try { return fn(); } finally { figure = prev; }
}

function bodySdf(x, y, z) {
  z -= bend(y);
  const dome = sdEllipsoid(x, y - 0.84, z, 0.22, 0.42, 0.185);
  const lower = sdEllipsoid(x, y - 0.5, z, 0.2, 0.26, 0.165);
  // Little round belly sagging over the waistband.
  const k = figure.belly;
  const belly = sdEllipsoid(x, y - 0.56, z - (0.06 + 0.07 * k), 0.18 * (0.8 + 0.2 * k), 0.18 * (0.85 + 0.15 * k), 0.17 * (0.7 + 0.3 * k));
  const d = smin(smin(dome, lower, 0.2), belly, 0.1);
  // Soft, slightly flattened underside resting on the legs.
  // Flattish chest: a soft limit in front of the pecs that slopes gently forward into the belly
  // (no crease where they meet) and fades out over the face.
  const low = Math.max(0, 0.8 - y), high = Math.max(0, y - 0.84);
  const chest = z - bend(y) - 0.172 - low * 0.45 - low * low * 5 - high * high * 25;
  let shape = smax(d, chest, 0.08);
  if (figure.bust > 0) {
    // Two soft rounded forms on the chest, blended smoothly into it.
    const bust = Math.min(...[-1, 1].map((s) => sdEllipsoid(x - s * 0.08, y - 0.665, z - 0.172, 0.085, 0.072, 0.085)));
    shape = smin(shape, bust + 0.02 * (1 - figure.bust), 0.06);
  }
  if (figure.chin > 0) {
    // Fill under the face so it runs smoothly down to the chest: the men's moustache hides that
    // overhang, bare it looks like a beak.
    shape = smin(shape, sdEllipsoid(x, y - 0.85, z - 0.03, 0.15, 0.085, 0.14), 0.05);
  }
  return smax(shape, -(y - 0.3), 0.07);
}

// Binary search from the bent body axis towards +z (front) or +x (side).
function surfaceZ(x, y) {
  let lo = bend(y), hi = lo + 0.6;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (bodySdf(x, y, mid) > 0) hi = mid; else lo = mid;
  }
  return lo;
}
function surfaceX(y) {
  let lo = 0, hi = 0.6;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (bodySdf(mid, y, bend(y)) > 0) hi = mid; else lo = mid;
  }
  return lo;
}
function topY() {
  let lo = 0.8, hi = 1.6;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (bodySdf(0, mid, bend(mid)) > 0) hi = mid; else lo = mid;
  }
  return lo;
}

function buildSdfGeometry(sdf, [cx, cy, cz], half, res) {
  const mc = new MarchingCubes(res, new THREE.MeshBasicMaterial(), false, false, 80000);
  mc.isolation = 0;
  const hs = res / 2, cell = half / hs;
  const at = (i, j, k) => sdf(cx + ((i - hs) / hs) * half, cy + ((j - hs) / hs) * half, cz + ((k - hs) / hs) * half);
  // Blocks of B^3 voxels: one sample at the block centre, and when the surface is clearly out of reach
  // the whole block takes that value (only the sign matters away from the surface). The margin allows
  // for distance functions that are not exact (blends, scaled shapes).
  const B = 4, reach = cell * B * 2.4;
  for (let bk = 0; bk < res; bk += B) for (let bj = 0; bj < res; bj += B) for (let bi = 0; bi < res; bi += B) {
    const kn = Math.min(res, bk + B), jn = Math.min(res, bj + B), in_ = Math.min(res, bi + B);
    const d = at((bi + in_ - 1) / 2, (bj + jn - 1) / 2, (bk + kn - 1) / 2);
    const far = Math.abs(d) > reach;
    for (let k = bk; k < kn; k++) for (let j = bj; j < jn; j++) for (let i = bi; i < in_; i++) {
      // MarchingCubes treats field > isolation as inside.
      mc.field[i + j * res + k * res * res] = -(far ? d : at(i, j, k));
    }
  }
  mc.update();
  const pos = mc.geometry.attributes.position.array.slice(0, mc.count * 3);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = cx + pos[i] * half;
    pos[i + 1] = cy + pos[i + 1] * half;
    pos[i + 2] = cz + pos[i + 2] * half;
  }
  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo = mergeVertices(geo, 1e-5);
  geo.computeVertexNormals();
  return geo;
}

// Shorts shell: the body slightly inflated, kept below the waist. UVs wrap around for the denim weave.
const WAIST = 0.47;
const SHORTS_HEM = 0.2;
// White tank top: a thin shell from the waist (tucked in the shorts) up to a scooped neckline,
// with armholes around the arm roots and straps rising either side of them.
const TANK = { front: 0.66, back: 0.82, neckW: 0.9, strap: 0.07, armR: 0.09 };
// Narrow scoop just under the moustache, high everywhere else.
const tankTop = (a) => TANK.back - (TANK.back - TANK.front) * Math.exp(-((a / TANK.neckW) ** 2))
  + TANK.strap * Math.exp(-(((Math.abs(a) - Math.PI / 2) / 0.42) ** 2));
const shoulderPoint = () => [surfaceX(SHOULDER_Y) + 0.015, SHOULDER_Y, bend(SHOULDER_Y) - 0.03];
function buildTankGeometry() {
  const [sx, sy, sz] = shoulderPoint();
  const region = (x, y, z) => {
    const a = Math.atan2(x, z - bend(y));
    const d = Math.max(WAIST - 0.02 - y, y - tankTop(a));
    return Math.max(d, TANK.armR - Math.hypot(Math.abs(x) - sx, y - sy, z - sz));
  };
  const geo = buildSdfGeometry((x, y, z) => smax(bodySdf(x, y, z) - 0.022, region(x, y, z), 0.006), [0, 0.66, 0.08], 0.4, 76);
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = Math.atan2(p.getX(i), p.getZ(i)) / (Math.PI * 2) + 0.5;
    uv[i * 2 + 1] = p.getY(i) * 1.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// Cowboy's denim shirt: like the tank top but up to a collar all round, with a small V at the front,
// and no armholes (the sleeves start there).
const SHIRT = { back: 0.85, dip: 0.1, width: 0.4 };
const shirtTop = (a) => SHIRT.back - SHIRT.dip * Math.exp(-((a / SHIRT.width) ** 2));
function buildShirtGeometry() {
  const region = (x, y, z) => Math.max(WAIST - 0.02 - y, y - shirtTop(Math.atan2(x, z - bend(y))));
  const geo = buildSdfGeometry((x, y, z) => smax(bodySdf(x, y, z) - 0.026, region(x, y, z), 0.006), [0, 0.66, 0.08], 0.42, 76);
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = Math.atan2(p.getX(i), p.getZ(i)) / (Math.PI * 2) + 0.5;
    uv[i * 2 + 1] = p.getY(i) * 1.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// Triangle scarf worn by the women: knotted round the neck, its top edge rising to a point in front
// (where the men have their moustache), the triangle hanging down onto the chest. The fur under it is
// cut away along the same outline (see addFur).
const SCARF = { top: 0.855, lift: 0.03, liftW: 0.6, point: 0.63, half: 1.15, off: 0.082 };
const scarfEdge = (a) => SCARF.top + SCARF.lift * Math.exp(-((a / SCARF.liftW) ** 2));

// Scalp hair outline (rig space): down to the nape, and in front only behind the face until the
// hairline, above which it comes forward over the top of the head.
const HAIR = { nape: 0.92, front: 0.03, line: 1.06 };

// Old, yellowed ribbed cotton with sweat marks and smudges.
function ribTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e8dcb4';
  g.fillRect(0, 0, 256, 256);
  const blot = (x, y, r, color) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  for (let i = 0; i < 26; i++) blot(rng() * 256, rng() * 256, 20 + rng() * 45, `rgba(${190 + rng() * 30}, ${160 + rng() * 25}, 80, 0.22)`);
  for (let i = 0; i < 9; i++) blot(rng() * 256, rng() * 256, 6 + rng() * 14, `rgba(110, 80, 45, ${0.2 + rng() * 0.2})`);
  // Fine vertical knit ribs.
  for (let x = 0; x < 256; x += 4) {
    g.fillStyle = 'rgba(100, 85, 60, 0.14)';
    g.fillRect(x, 0, 1.5, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 1);
  return t;
}

function buildShortsGeometry() {
  const geo = buildSdfGeometry((x, y, z) => smax(bodySdf(x, y, z) - 0.03, y - WAIST, 0.01), [0, 0.38, 0], 0.32, 56);
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = Math.atan2(p.getX(i), p.getZ(i)) / (Math.PI * 2) + 0.5;
    uv[i * 2 + 1] = p.getY(i) * 1.5;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// Boot foot (in boot space, before the boot's scale): rounded heel and toe cap blended into one
// shape with a flat underside, then a bevelled sole and heel extruded from the exact footprint.
const SOLE_TOP = -0.052;
// Footprint just above the cut, traced radially around the middle of the foot.
function traceFootprint(footSdf) {
  const outline = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, sa = Math.sin(a), ca = Math.cos(a);
    let lo = 0, hi = 0.24;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (footSdf(mid * sa, SOLE_TOP + 0.008, 0.03 + mid * ca) > 0) hi = mid; else lo = mid;
    }
    outline.push(new THREE.Vector2((lo + 0.005) * sa, 0.03 + (lo + 0.005) * ca));
  }
  return outline;
}
// Shape (x, y) becomes (x, z) once rotated; extrusion then goes downwards.
function extrude(pts, depth, bevel) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4,
  });
  g.rotateX(Math.PI / 2);
  return g;
}
let bootFoot;
function bootFootGeometries() {
  if (bootFoot) return bootFoot;
  const footSdf = (x, y, z) => {
    const heel = sdEllipsoid(x, y + 0.02, z, 0.062, 0.0465, 0.062);
    const toe = sdEllipsoid(x, y + 0.025, z - 0.065, 0.0646, 0.042, 0.078);
    return smax(smin(heel, toe, 0.03), -(y - SOLE_TOP), 0.006);
  };
  const upper = buildSdfGeometry(footSdf, [0, -0.02, 0.03], 0.13, 44);
  const outline = traceFootprint(footSdf);
  const sole = extrude(outline, 0.016, 0.003);
  sole.translate(0, SOLE_TOP - 0.003, 0);
  // Heel block under the back of the sole, flat across the arch.
  const back = outline.filter((p) => p.y < -0.012);
  back.sort((p, q) => Math.atan2(p.x, p.y - 0.03) - Math.atan2(q.x, q.y - 0.03));
  const heel = extrude(back.map((p) => new THREE.Vector2(p.x * 0.94, p.y * 0.94)), 0.007, 0.002);
  heel.translate(0, SOLE_TOP - 0.003 - 0.016 - 0.003 - 0.002, 0);
  // Thin lighter rubber seam where the upper meets the sole.
  const seam = new THREE.CatmullRomCurve3(outline.map((p) => new THREE.Vector3(p.x * 0.97, SOLE_TOP + 0.002, p.y)), true);
  const welt = new THREE.TubeGeometry(seam, 96, 0.0035, 5, true);
  bootFoot = { upper, sole, heel, welt };
  return bootFoot;
}

// Cowboy boots (santiags), same boot space and ground contact as the rubber boot: a long pointed toe,
// the heel of the foot raised on a tall slanted heel, and a tall stitched shaft dipping in a V at the
// front and back, with pull tabs at the sides.
let santiag;
function santiagGeometries() {
  if (santiag) return santiag;
  const footSdf = (x, y, z) => {
    const heel = sdEllipsoid(x, y + 0.018, z, 0.056, 0.048, 0.058);
    // The toe narrows to a point.
    const taper = 1 + Math.max(0, z - 0.06) * 9;
    const toe = sdEllipsoid(x * taper, y + 0.028, z - 0.08, 0.057, 0.038, 0.125);
    return smax(smin(heel, toe, 0.035), -(y - SOLE_TOP), 0.006);
  };
  const upper = buildSdfGeometry(footSdf, [0, -0.015, 0.06], 0.17, 50);
  const outline = traceFootprint(footSdf);
  const sole = extrude(outline, 0.014, 0.002);
  sole.translate(0, SOLE_TOP - 0.002, 0);
  // The back of the foot rides up onto the heel.
  const LIFT_H = 0.022;
  const lift = (z) => LIFT_H * THREE.MathUtils.smoothstep(-z, -0.03, 0.05);
  for (const g of [upper, sole]) {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) + lift(pos.getZ(i)));
    g.computeVertexNormals();
  }
  // Tall heel from the ground (where the rubber boot's heel stands) up under the raised sole,
  // narrower and pushed forward at the bottom.
  const GROUND = -0.087, top = SOLE_TOP - 0.018 + LIFT_H;
  const back = outline.filter((p) => p.y < -0.015);
  back.sort((p, q) => Math.atan2(p.x, p.y - 0.03) - Math.atan2(q.x, q.y - 0.03));
  const heel = extrude(back.map((p) => new THREE.Vector2(p.x * 0.9, p.y * 0.92)), top - GROUND - 0.004, 0.002);
  heel.translate(0, top - 0.002, 0);
  const hp = heel.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    const k = THREE.MathUtils.clamp((top - hp.getY(i)) / (top - GROUND), 0, 1);
    hp.setX(i, hp.getX(i) * (1 - 0.15 * k));
    hp.setZ(i, hp.getZ(i) * (1 - 0.2 * k) + 0.012 * k);
  }
  heel.computeVertexNormals();

  const shaft = new THREE.LatheGeometry([
    new THREE.Vector2(0.054, -0.03), new THREE.Vector2(0.056, 0.04), new THREE.Vector2(0.062, 0.11), new THREE.Vector2(0.068, 0.17), new THREE.Vector2(0.071, 0.2),
  ], 32);
  const sp = shaft.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    if (sp.getY(i) < 0.19) continue;
    const a = Math.atan2(sp.getX(i), sp.getZ(i));
    sp.setY(i, sp.getY(i) - 0.032 * (Math.exp(-((a / 0.5) ** 2)) + Math.exp(-(((Math.PI - Math.abs(a)) / 0.5) ** 2))));
  }
  shaft.computeVertexNormals();
  // Decorative stitching: a wavy line round the shaft and a scroll up the front and back.
  const ringAt = (y0, amp, waves, r) => new THREE.CatmullRomCurve3(Array.from({ length: 72 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2;
    return new THREE.Vector3(Math.sin(a) * r, y0 + amp * Math.cos(waves * a), Math.cos(a) * r);
  }), true);
  const stitches = [ringAt(0.125, 0.022, 2, 0.0665), ringAt(0.085, 0.012, 4, 0.0625)].map((c) => new THREE.TubeGeometry(c, 144, 0.0026, 4, true));
  santiag = { upper, sole, heel, shaft, stitches };
  return santiag;
}

// Cowboy hat: a wide brim curled up at the sides, a tall crown with a deep centre crease and front
// pinches, a leather band with a silver concho.
function createCowboyHat(color) {
  const felt = new THREE.MeshStandardMaterial({ color, roughness: 0.8, vertexColors: true, side: THREE.DoubleSide });
  const hat = new THREE.Group();
  const curl = (a, r) => {
    const k = Math.max(0, (r - 0.17) / 0.21);
    // Sides (+-x) roll up, front and back dip a little.
    return k * k * (0.12 * Math.cos(a) ** 2 - 0.025 * Math.sin(a) ** 2);
  };
  const brimPts = [];
  for (let i = 0; i <= 10; i++) brimPts.push(new THREE.Vector2(0.15 + (i / 10) * 0.23, 0.006));
  for (let i = 10; i >= 0; i--) brimPts.push(new THREE.Vector2(0.15 + (i / 10) * 0.23, -0.006));
  const brimGeo = new THREE.LatheGeometry(brimPts, 64);
  const bp = brimGeo.attributes.position;
  const shade = new Float32Array(bp.count * 3);
  for (let i = 0; i < bp.count; i++) {
    const a = Math.atan2(bp.getZ(i), bp.getX(i)), r = Math.hypot(bp.getX(i), bp.getZ(i));
    bp.setY(i, bp.getY(i) + curl(a, r));
    const under = (i % brimPts.length) > 10 ? 0.6 : 1;
    shade.fill(under, i * 3, i * 3 + 3);
  }
  brimGeo.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  brimGeo.computeVertexNormals();
  hat.add(new THREE.Mesh(brimGeo, felt));
  const edge = Array.from({ length: 96 }, (_, i) => {
    const a = (i / 96) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a) * 0.38, curl(a, 0.38), Math.sin(a) * 0.38);
  });
  const edgeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.7), roughness: 0.75 });
  hat.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true), 192, 0.008, 6, true), edgeMat));

  const crownPts = [
    new THREE.Vector2(0.165, 0), new THREE.Vector2(0.17, 0.07), new THREE.Vector2(0.166, 0.14), new THREE.Vector2(0.155, 0.19),
    new THREE.Vector2(0.13, 0.218), new THREE.Vector2(0.08, 0.226), new THREE.Vector2(0.03, 0.222), new THREE.Vector2(0, 0.22),
  ];
  const crownGeo = new THREE.LatheGeometry(crownPts, 48);
  const cp = crownGeo.attributes.position;
  const cshade = new Float32Array(cp.count * 3).fill(1);
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i);
    const top = Math.max(0, (y - 0.13) / 0.095);
    let dy = -0.055 * Math.exp(-((x / 0.055) ** 2)) * top;
    dy -= 0.035 * Math.exp(-(((Math.abs(x) - 0.085) / 0.04) ** 2) - (((z - 0.12) / 0.05) ** 2)) * top;
    cp.setY(i, y + dy);
  }
  crownGeo.setAttribute('color', new THREE.BufferAttribute(cshade, 3));
  crownGeo.computeVertexNormals();
  hat.add(new THREE.Mesh(crownGeo, felt));
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.1715, 0.1715, 0.03, 40, 1, true), new THREE.MeshStandardMaterial({ color: '#1e1410', roughness: 0.5 }));
  band.position.y = 0.03;
  hat.add(band);
  const concho = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.006, 16), new THREE.MeshStandardMaterial({ color: '#d9dde2', metalness: 0.9, roughness: 0.25 }));
  concho.rotation.z = Math.PI / 2;
  concho.position.set(0.175, 0.03, 0.02);
  hat.add(concho);
  hat.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  hat.userData.felt = felt;
  hat.userData.edge = edgeMat;
  return hat;
}

function surfacePoint(a, y, off) {
  const sa = Math.sin(a), ca = Math.cos(a), zc = bend(y);
  let lo = 0, hi = 0.6;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    if (bodySdf(mid * sa, y, zc + mid * ca) > 0) hi = mid; else lo = mid;
  }
  const r = lo + off;
  return new THREE.Vector3(r * sa, y, zc + r * ca);
}

// Dashed orange topstitching along a tube's length.
let stitchTex;
function stitchMat(length) {
  if (!stitchTex) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 2;
    const g = c.getContext('2d');
    g.fillStyle = '#e09a3e';
    g.fillRect(0, 0, 10, 2);
    stitchTex = new THREE.CanvasTexture(c);
    stitchTex.colorSpace = THREE.SRGBColorSpace;
    stitchTex.wrapS = THREE.RepeatWrapping;
  }
  const map = stitchTex.clone();
  map.repeat.set(Math.max(1, Math.round(length / 0.011)), 1);
  map.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, transparent: false, roughness: 0.8 });
  mat.userData.stitch = true;
  return mat;
}

// An outfit is built from dozens of small meshes (pockets, buttons, rivets, stitches), each one more
// draw call for every farmer on screen. Those hanging from the same joint in the same material are
// fused into one mesh. parts: a piece's meshes and groups, updated in place.
let stitchShared;
function mergeParts(parts) {
  const groups = new Map();
  const plain = (o) => o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !o.children.length && !o.geometry.isInstancedBufferGeometry
    && !Array.isArray(o.material) && !o.material.vertexColors && !o.geometry.morphAttributes.position;
  for (const part of parts) part.traverse?.((o) => {
    if (!plain(o) || !o.parent) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    // Small parts cast no shadow (see dropSmallShadows): kept apart so fusing them does not bring it back.
    const small = o.geometry.boundingSphere.radius * Math.max(o.scale.x, o.scale.y, o.scale.z) * SCALE < 0.05;
    const key = `${o.parent.uuid}|${o.material.userData.stitch ? 'stitch' : o.material.uuid}|${small}|${o.visible}|${o.renderOrder}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ mesh: o, small });
  });
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const { mesh: first, small } = group[0];
    const stitches = first.material.userData.stitch;
    const geos = group.map(({ mesh }) => {
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      // Each stitch has its dashes repeated by its own material: written into the mesh instead.
      if (stitches) { const uv = g.attributes.uv, n = mesh.material.map.repeat.x; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * n); }
      mesh.updateMatrix();
      return g.applyMatrix4(mesh.matrix);
    });
    const merged = mergeGeometries(geos);
    if (!merged) continue;
    if (stitches) stitchShared ||= stitchMat(0);
    const fused = new THREE.Mesh(merged, stitches ? stitchShared : first.material);
    fused.castShadow = !small && first.castShadow;
    fused.receiveShadow = first.receiveShadow;
    fused.renderOrder = first.renderOrder;
    first.parent.add(fused);
    for (const { mesh } of group) {
      mesh.parent.remove(mesh);
      mesh.geometry.dispose();
      if (stitches) { mesh.material.map.dispose(); mesh.material.dispose(); }
      const i = parts.indexOf(mesh);
      if (i >= 0) parts.splice(i, 1);
    }
    parts.push(fused);
  }
}

function denimTexture(base = '#4a73a6') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  // Diagonal twill weave with a little faded speckle.
  g.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  g.lineWidth = 1;
  for (let i = -128; i < 128; i += 4) {
    g.beginPath();
    g.moveTo(i, 128);
    g.lineTo(i + 128, 0);
    g.stroke();
  }
  for (let i = 0; i < 500; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255, 255, 255, 0.08)' : 'rgba(10, 20, 50, 0.1)';
    g.fillRect(rng() * 128, rng() * 128, 2, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

// Buffalo check flannel: wide dark bands crossing over the base colour, with a soft brushed fuzz.
function plaidTexture(base) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(20, 8, 8, 0.55)';
  g.fillRect(0, 0, 64, 128);
  g.fillRect(0, 0, 128, 64);
  // Thin light threads through the middle of each band.
  g.fillStyle = 'rgba(255, 220, 200, 0.12)';
  for (const v of [30, 94]) { g.fillRect(v, 0, 3, 128); g.fillRect(0, v, 128, 3); }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.07)';
    g.fillRect(rng() * 128, rng() * 128, 1 + rng() * 2, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  return t;
}

// Bandana print: the base colour scattered with little white flowers and dots.
const bandanas = {};
function bandanaTexture(base) {
  if (bandanas[base]) return bandanas[base];
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255, 255, 255, 0.85)';
  for (const [x, y] of [[16, 16], [48, 48]]) {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      g.beginPath();
      g.arc(x + Math.cos(a) * 4, y + Math.sin(a) * 4, 2.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  for (const [x, y] of [[48, 16], [16, 48], [32, 32], [0, 32], [32, 0]]) { g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(22, 22);
  bandanas[base] = t;
  return t;
}

// Sturdy work canvas: a fine square weave with a little wear.
function canvasTexture(base) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 128; i += 3) {
    g.fillStyle = 'rgba(0, 0, 0, 0.08)';
    g.fillRect(i, 0, 1, 128);
    g.fillStyle = 'rgba(255, 255, 255, 0.05)';
    g.fillRect(0, i, 128, 1);
  }
  for (let i = 0; i < 400; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255, 240, 220, 0.07)' : 'rgba(30, 15, 5, 0.1)';
    g.fillRect(rng() * 128, rng() * 128, 2, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

const buildBodyGeometry = () => buildSdfGeometry(bodySdf, [0, 0.78, 0.14], 0.6, 80);

// Lanky purple farmer: tall swaybacked body with a round belly, long thin legs in oversized farm boots, dangling arms,
// big expressive eyes, bushy moustache and eyebrows, straw hat.
const SCALE = 0.65;
const LIFT = 0.49;
const EYE_Y = 0.97;
const SHOULDER_Y = 0.8;
const FLIP_PIVOT = 0.8;
// Thigh and shin length, and the boot's heel and toe contact points (y, z) relative to the ankle.
const LEG = 0.36;
const HEEL = [-0.109, -0.051];
const TOE = [-0.109, 0.17];

// Fur colours: skin under the fur, fur roots and tips. The ribbon is the hat band.
const DEFAULT_LOOK = { skin: '#5e37a3', root: '#5b33a0', tip: '#b48cf2', ribbon: '#c8452f' };

// The characters players can pick in the lobby. badge: the colour shown on the lobby card's band.
export const SKINS = [
  { id: 'farmer', name: 'Farmer', colors: DEFAULT_LOOK, badge: DEFAULT_LOOK.ribbon },
  { id: 'cowboy', name: 'Cowboy', outfit: { top: 'western', hat: 'cowboyHat', hatColor: '#ff2a2a', boots: 'santiags', pack: 'packLeather' }, badge: '#ff2a2a',
    colors: { skin: '#b0571f', root: '#a84f1a', tip: '#f4b56a', ribbon: '#c8452f' } },
  { id: 'lumberjack', name: 'Lumberjack', outfit: { top: 'flannel', shorts: 'canvas', hat: 'chapka', boots: 'workBoots', pack: 'packBedroll' }, badge: '#b8241e',
    colors: { skin: '#d9779c', root: '#cf6b93', tip: '#ffc4dc', ribbon: '#c8452f' } },
];
// The women's versions: slimmer figure, no moustache but eyelashes and a triangle scarf; overalls,
// western jeans and a shirt dress.
SKINS.push(
  { ...SKINS[0], id: 'farmgirl', name: 'Farmgirl', body: 'f', face: { moustache: false, lashes: true },
    outfit: { bottom: 'overalls', scarf: '#d23b2f', hair: 'hairBraids', pack: 'packWicker' } },
  { ...SKINS[1], id: 'cowgirl', name: 'Cowgirl', body: 'f', face: { moustache: false, lashes: true },
    outfit: { ...SKINS[1].outfit, bottom: 'jeansWestern', scarf: '#f2b705', hair: 'hairLong' } },
  { ...SKINS[2], id: 'lumberjill', name: 'Lumberjill', body: 'f', face: { moustache: false, lashes: true },
    outfit: { ...SKINS[2].outfit, bottom: 'skirtPlaid', scarf: '#2f6b44', hair: 'hairPony' } },
);
// Lobby order alternates: each man followed by his female version.
SKINS.splice(0, SKINS.length, ...[0, 3, 1, 4, 2, 5].map((i) => SKINS[i]));

export function createCharacter(colors = DEFAULT_LOOK) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  // The whole character is modelled at full size and shrunk here, keeping its proportions.
  const scaled = new THREE.Group();
  scaled.scale.setScalar(SCALE);
  root.add(scaled);
  scaled.add(body);
  // Everything above the hips; raised so the long legs fit underneath.
  const rig = new THREE.Group();
  rig.position.y = LIFT;
  body.add(rig);

  const purple = new THREE.MeshStandardMaterial({ color: colors.skin, roughness: 0.9 });
  const white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25 });
  const black = new THREE.MeshStandardMaterial({ color: '#15101e', roughness: 0.2 });

  const torso = new THREE.Mesh(buildBodyGeometry(), purple);
  torso.castShadow = true;
  rig.add(torso);

  // Cut-off jean shorts: a shell around the hips, then one tube per leg.
  const beforeShorts = new Set(rig.children);
  const denimMat = new THREE.MeshStandardMaterial({ map: denimTexture(), roughness: 0.85, side: THREE.DoubleSide });
  const denimLight = new THREE.MeshStandardMaterial({ map: denimTexture('#7da2cc'), roughness: 0.9 });
  const pants = new THREE.Mesh(buildShortsGeometry(), denimMat);
  pants.castShadow = true;
  rig.add(pants);
  // Jeans details, all laid on the shorts surface: (angle around the body, height).
  const at = (a, y, off = 0.034) => surfacePoint(a, y, off);
  const stitch = (pts, { closed = false, off = 0.034, parent = rig } = {}) => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([a, y]) => at(a, y, off)), closed);
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 6, 0.0032, 4, closed), stitchMat(curve.getLength()));
    parent.add(mesh);
    return mesh;
  };
  const ring = (y, off, from = 0, to = Math.PI * 2, n = 40) =>
    Array.from({ length: n }, (_, i) => [from + ((to - from) * i) / n, y]);
  const waistCurve = new THREE.CatmullRomCurve3(ring(WAIST, 0.036).map(([a, y]) => at(a, y, 0.036)), true);
  const waistband = new THREE.Mesh(new THREE.TubeGeometry(waistCurve, 80, 0.017, 8, true), denimLight);
  waistband.castShadow = true;
  rig.add(waistband);
  stitch(ring(WAIST - 0.03, 0), { closed: true });
  // Belt loops all around.
  for (const a of [-1.1, -0.45, 0.45, 1.1, Math.PI - 0.5, Math.PI + 0.5]) {
    const loop = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.05, 0.008), denimLight);
    loop.position.copy(at(a, WAIST - 0.004, 0.054));
    loop.rotation.y = a;
    rig.add(loop);
  }
  const brass = new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.8, roughness: 0.35 });
  const button = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 14), brass);
  button.rotation.x = Math.PI / 2;
  button.position.copy(at(0, WAIST, 0.055));
  // Fly: J-shaped stitch and a centre seam down to the crotch.
  stitch([[0, WAIST - 0.035], [0, WAIST - 0.12], [0, 0.34], [0, 0.31]], { off: 0.03 });
  // Front pocket openings, rivets on their corners, side seams.
  for (const side of [-1, 1]) {
    stitch([[side * 0.5, WAIST - 0.035], [side * 0.62, WAIST - 0.085], [side * 0.82, WAIST - 0.115], [side * 1.08, WAIST - 0.12]]);
    stitch([[side * 0.46, WAIST - 0.035], [side * 0.58, WAIST - 0.09], [side * 0.8, WAIST - 0.125], [side * 1.08, WAIST - 0.13]], { off: 0.033 });
    for (const [a, y] of [[side * 0.5, WAIST - 0.04], [side * 1.08, WAIST - 0.125]]) {
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), brass);
      rivet.position.copy(at(a, y, 0.036));
      rig.add(rivet);
    }
    stitch([[side * Math.PI / 2, WAIST - 0.035], [side * Math.PI / 2, 0.38], [side * Math.PI / 2, 0.31]], { off: 0.031 });
    // Back patch pocket: pointed pentagon with double stitching.
    const c = Math.PI + side * 0.42;
    const pocket = [[-0.27, WAIST - 0.05], [0.27, WAIST - 0.05], [0.25, WAIST - 0.15], [0, WAIST - 0.185], [-0.25, WAIST - 0.15]];
    const shape = new THREE.Shape(pocket.map(([da, y]) => new THREE.Vector2(da, y)));
    const geo = new THREE.ShapeGeometry(shape, 6);
    const pp = geo.attributes.position;
    for (let i = 0; i < pp.count; i++) {
      const v = at(c + pp.getX(i), pp.getY(i), 0.04);
      pp.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    rig.add(new THREE.Mesh(geo, denimMat));
    const inset = (k) => pocket.map(([da, y]) => [c + da * k, WAIST - 0.11 + (y - WAIST + 0.11) * k]);
    stitch([...inset(0.88), inset(0.88)[0]], { off: 0.043 });
    stitch([...inset(0.78), inset(0.78)[0]], { off: 0.043 });
  }
  // Leather brand patch on the back of the waistband.
  const patch = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.006), new THREE.MeshStandardMaterial({ color: '#8a5a32', roughness: 0.7 }));
  patch.position.copy(at(Math.PI + 0.3, WAIST - 0.003, 0.055));
  patch.rotation.y = Math.PI + 0.3;
  rig.add(patch);
  rig.add(button);
  // Zip fly: a raised flap over the zip, with a little brass pull peeking out at the top.
  const flyShape = new THREE.Shape([[-0.015, WAIST - 0.03], [0.19, WAIST - 0.03], [0.19, WAIST - 0.1], [0.12, WAIST - 0.15], [-0.015, WAIST - 0.16]]
    .map(([a, y]) => new THREE.Vector2(a, y)));
  const flyGeo = new THREE.ShapeGeometry(flyShape, 4);
  const fp = flyGeo.attributes.position;
  for (let i = 0; i < fp.count; i++) {
    const v = at(fp.getX(i), fp.getY(i), 0.038);
    fp.setXYZ(i, v.x, v.y, v.z);
  }
  flyGeo.computeVertexNormals();
  rig.add(new THREE.Mesh(flyGeo, denimMat));
  stitch([[0.16, WAIST - 0.035], [0.17, WAIST - 0.09], [0.13, WAIST - 0.135], [0.02, WAIST - 0.15]], { off: 0.041 });
  stitch([[-0.01, WAIST - 0.035], [-0.012, WAIST - 0.1], [-0.012, WAIST - 0.155]], { off: 0.041 });
  const zipPull = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, 0.004), brass);
  zipPull.position.copy(at(-0.03, WAIST - 0.048, 0.04));
  zipPull.rotation.set(-0.2, -0.03, 0);
  rig.add(zipPull);

  // Everything added for the shorts, hidden when a skirt or dress is worn instead.
  const shortsParts = rig.children.filter((c) => !beforeShorts.has(c));

  // Yellowed tank top with a rolled binding along the front and back necklines (for the figure being built).
  function buildTank(add) {
    const tank = new THREE.Mesh(buildTankGeometry(), new THREE.MeshStandardMaterial({ map: ribTexture(), roughness: 0.95 }));
    tank.castShadow = true;
    add(tank);
    const bindingMat = new THREE.MeshStandardMaterial({ color: '#dccd9e', roughness: 0.95 });
    for (const c of [0, Math.PI]) {
      const pts = Array.from({ length: 17 }, (_, i) => {
        const a = c - 0.95 + (1.9 * i) / 16;
        return surfacePoint(a, tankTop(a) - 0.006, 0.024);
      });
      add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.008, 6), bindingMat));
    }
  }
  // The farmer's own top and boots, hidden when another outfit is worn.
  const farmerTop = [], farmerBoots = [];
  buildTank((m) => { rig.add(m); farmerTop.push(m); });

  // Legs: hip -> thigh -> knee -> shin -> ankle, ending in a rubber farm boot.
  const rubber = new THREE.MeshStandardMaterial({ color: '#f2c21b', roughness: 0.45, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#ffd84a', roughness: 0.5 });
  const soleMat = new THREE.MeshStandardMaterial({ color: '#2b2420', roughness: 0.8 });
  const legs = [], thighs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.09, 0.34 + LIFT, 0);
    body.add(hip);
    // Long and thin, longer than the arms.
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.32, 6, 12), purple);
    thigh.position.y = -0.18;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -LEG;
    hip.add(knee);
    const kneeCap = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), purple);
    knee.add(kneeCap);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.3, 6, 12), purple);
    shin.position.y = -0.17;
    knee.add(shin);
    const ankle = new THREE.Group();
    ankle.position.y = -LEG;
    knee.add(ankle);

    // Boot: flared shaft with a rolled rim, rounded toe cap, thick sole with a small heel.
    // A size too big: wide shaft around the thin shin, long toe.
    const boot = new THREE.Group();
    boot.scale.set(1.3, 1.3, 1.4);
    boot.position.z = 0.012;
    ankle.add(boot);
    // The shaft follows the shin so the leg never pokes through it; only the foot pivots at the ankle,
    // and the round heel hides the joint.
    const bootShaft = new THREE.Group();
    bootShaft.scale.copy(boot.scale);
    bootShaft.position.set(0, ankle.position.y, boot.position.z);
    knee.add(bootShaft);
    const shaft = new THREE.Mesh(new THREE.LatheGeometry([
      new THREE.Vector2(0.058, -0.02), new THREE.Vector2(0.06, 0.04), new THREE.Vector2(0.064, 0.09), new THREE.Vector2(0.068, 0.12),
    ], 20), rubber);
    bootShaft.add(shaft);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.011, 8, 24), rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.12;
    bootShaft.add(rim);
    const inside = new THREE.Mesh(new THREE.CircleGeometry(0.06, 20), soleMat);
    inside.rotation.x = -Math.PI / 2;
    inside.position.y = 0.105;
    bootShaft.add(inside);
    // Foot as one moulded piece sitting flush on a sole cut from its own footprint.
    const foot = bootFootGeometries();
    const upper = new THREE.Mesh(foot.upper, rubber);
    const sole = new THREE.Mesh(foot.sole, soleMat);
    const heel = new THREE.Mesh(foot.heel, soleMat);
    const welt = new THREE.Mesh(foot.welt, rimMat);
    boot.add(upper, sole, heel, welt);
    farmerBoots.push(shaft, rim, inside, upper, sole, heel, welt);
    [thigh, kneeCap, shin, shaft, upper, sole, heel].forEach((m) => { m.castShadow = true; });
    thighs.push(thigh);

    // Short denim leg: flared open tube with a rolled cuff, swinging with the thigh.
    const shortLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.082, 0.16, 22, 1, true), denimMat);
    shortLeg.position.y = -0.065;
    hip.add(shortLeg);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.014, 8, 26), denimLight);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.14;
    hip.add(cuff);
    // Hem stitching and a few frayed threads hanging under the cuff.
    const hemStitch = new THREE.Mesh(new THREE.TorusGeometry(0.0815, 0.0032, 4, 40), stitchMat(0.5));
    hemStitch.rotation.x = Math.PI / 2;
    hemStitch.position.y = -0.118;
    hip.add(hemStitch);
    const threadMat = new THREE.MeshStandardMaterial({ color: '#c9d8ea', roughness: 1 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rng() * 0.3, len = 0.012 + rng() * 0.02;
      const thread = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0015, len, 3), threadMat);
      thread.position.set(Math.sin(a) * 0.085, -0.152 - len / 2, Math.cos(a) * 0.085);
      thread.rotation.set(Math.cos(a) * 0.25, 0, -Math.sin(a) * 0.25);
      hip.add(thread);
      shortsParts.push(thread);
    }
    [shortLeg, cuff].forEach((m) => { m.castShadow = true; });
    shortsParts.push(shortLeg, cuff, hemStitch);
    legs.push({ hip, knee, ankle, side: s, boot, bootShaft });
  }

  // Jointed arms: shoulder -> upper arm -> elbow -> forearm -> relaxed closed hand.
  const arms = [];
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * (surfaceX(SHOULDER_Y) + 0.015), SHOULDER_Y, bend(SHOULDER_Y) - 0.03);
    rig.add(shoulder);
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), purple);
    shoulder.add(joint);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.23, 6, 12), purple);
    upper.position.y = -0.14;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.27;
    shoulder.add(elbow);
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.21, 6, 12), purple);
    forearm.position.y = -0.13;
    elbow.add(forearm);
    const hand = new THREE.Group();
    hand.position.y = -0.27;
    elbow.add(hand);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 10), purple);
    palm.scale.set(0.9, 1.05, 0.85);
    hand.add(palm);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.03, 4, 8), purple);
    // Thumb resting against the closed hand, pointing down.
    thumb.position.set(-s * 0.01, -0.012, 0.042);
    thumb.rotation.x = 0.35;
    hand.add(thumb);
    [joint, upper, forearm, palm, thumb].forEach((m) => { m.castShadow = true; });
    arms.push({ shoulder, elbow, hand, side: s });
  }

  // Face: simple cartoon eyes.
  const face = new THREE.Group();
  rig.add(face);
  const eyes = [];
  for (const s of [-1, 1]) {
    const ex = s * 0.095, ey = EYE_Y;
    const eye = new THREE.Group();
    eye.position.set(ex, ey, surfaceZ(ex, ey) - 0.022);
    eye.rotation.set(0, s * 0.28, 0, 'YXZ');
    face.add(eye);
    // Simple cartoon eye: round bulging white ball with a big black pupil.
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.08, 24, 16), white);
    ball.scale.set(1, 1, 0.9);
    eye.add(ball);
    const pupil = new THREE.Group();
    pupil.position.z = 0.08 * 0.9 - 0.02;
    eye.add(pupil);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.043, 18, 12), black);
    dot.scale.set(1, 1, 0.6);
    pupil.add(dot);
    // Eyelashes (for the women's skins): a fan of curled lashes along the top of the eyeball,
    // longest at the outer corner.
    const lashes = new THREE.Group();
    lashes.visible = false;
    for (let i = 0; i < 6; i++) {
      const k = i / 5;
      const az = s * THREE.MathUtils.lerp(-0.55, 0.95, k);
      const el = THREE.MathUtils.lerp(0.95, 0.7, Math.abs(k - 0.35));
      const n = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const len = 0.028 + 0.03 * k;
      const lash = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.005, len, 5), black);
      lash.geometry.translate(0, len / 2, 0);
      lash.position.copy(n).multiplyScalar(0.078);
      lash.position.z *= 0.9;
      // Out of the lid, flicking up and outwards.
      lash.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n.clone().add(new THREE.Vector3(s * 0.25 * k, 0.6, 0.15)).normalize());
      lashes.add(lash);
    }
    eye.add(lashes);
    eyes.push({ eye, pupil, side: s, lashes });
  }

  // Big bushy walrus moustache with upturned tips, sculpted along the face and furred like the body.
  const moustacheY = EYE_Y - 0.13;
  // Just in front of the lips, under the moustache: where a drink is held.
  const torchSpot = new THREE.Object3D();
  torchSpot.position.set(-0.42, 0.56, 0.36);
  torchSpot.rotation.z = 0.35;
  rig.add(torchSpot);
  const mouth = new THREE.Object3D();
  mouth.position.set(0, moustacheY - 0.06, surfaceZ(0, moustacheY - 0.06) + 0.11);
  rig.add(mouth);
  // Axe grip (handle along +y, the hand at the origin); it moves through the chop swing.
  const axeSpot = new THREE.Object3D();
  rig.add(axeSpot);
  // A plank carried flat across the body in front, both hands under its near edge.
  const plankSpot = new THREE.Object3D();
  plankSpot.position.set(0, 0.5, 0.32);
  rig.add(plankSpot);
  const strands = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 10; i++) {
      const k = i / 10;
      const x = side * (0.01 + 0.18 * k);
      const y = moustacheY - 0.055 * Math.sin(Math.PI * k * 0.85) + 0.07 * k ** 4;
      const r = 0.058 * (1 - k) ** 0.8 + 0.016;
      strands.push([x, y, surfaceZ(x, y) + r * 0.35, r]);
    }
  }
  const hairMat = new THREE.MeshStandardMaterial({ color: '#3d2416', roughness: 0.9 });
  // Blobby tuft from a chain of spheres [x, y, z, r], recentred on `center` so it can pivot there.
  const tuft = (spheres, center, half, res) => {
    const sdf = (x, y, z) => {
      let d = Infinity;
      for (const [sx, sy, sz, r] of spheres) d = smin(d, Math.hypot(x - sx, (y - sy) * 1.15, z - sz) - r, 0.04);
      return d;
    };
    const geo = buildSdfGeometry(sdf, center, half, res);
    geo.translate(-center[0], -center[1], -center[2]);
    const mesh = new THREE.Mesh(geo, hairMat);
    mesh.position.set(...center);
    mesh.castShadow = true;
    face.add(mesh);
    return mesh;
  };
  const moustache = tuft(strands, [0, moustacheY, surfaceZ(0, moustacheY)], 0.3, 56);
  const moustacheRest = moustache.position.clone();

  // Bushy eyebrows arched over each eye, inner ends raised for a slightly bewildered look.
  const browY = EYE_Y + 0.1;
  const brows = [-1, 1].map((side) => {
    const spheres = [];
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      const x = side * (0.03 + 0.14 * k);
      const y = browY + 0.022 * Math.sin(Math.PI * k) - 0.012 * k;
      const r = 0.034 - 0.014 * k;
      spheres.push([x, y, surfaceZ(x, y) + r * 0.4, r]);
    }
    const cx = side * 0.1;
    const mesh = tuft(spheres, [cx, browY, surfaceZ(cx, browY)], 0.16, 40);
    return { mesh, side, rest: mesh.position.clone() };
  });

  // Fur masks follow the actual eye positions; the third mask is unused now.
  eyes.forEach(({ eye }, i) => furUniforms.uMask.value[i].set(eye.position.x, eye.position.y, eye.position.z + 0.02, 0.06));
  furUniforms.uMask.value[2].set(0, -10, 0, 0);

  // Holder for whichever hat the outfit has.
  const hat = new THREE.Group();
  const strawHat = createHat(colors.ribbon);
  hat.add(strawHat);
  const hatBase = topY() - 0.09;
  hat.position.set(0.0, hatBase - 0.01, bend(hatBase) + 0.03);
  hat.rotation.set(0.03, 0, 0.1);
  rig.add(hat);
  const hatRest = hat.position.clone();

  // Wardrobe: each skin wears a top, shorts, a hat and boots. The farmer's pieces are built above; the
  // others are built the first time they are worn and then just shown or hidden.
  const keepIn = (parts) => (m, parent = rig) => {
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    parts.push(m);
    return m;
  };
  const projected = (pts, off) => {
    const geo = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([a, y]) => new THREE.Vector2(a, y))), 4);
    const gp = geo.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const v = at(gp.getX(i), gp.getY(i), off);
      gp.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    return geo;
  };
  // A disc lying flat on the shirt (its axis along the outward direction there), in rig space.
  const yAxis = new THREE.Vector3(0, 1, 0);
  const onSurface = (m, a, y, off) => {
    m.position.copy(at(a, y, off));
    m.quaternion.setFromUnitVectors(yAxis, at(a, y, 1).sub(at(a, y, 0)).normalize());
  };
  const neck = shirtTop(0);

  // Shirt tucked into the shorts: body, collar band and open wings, buttons down the front and
  // sleeves rolled up to the elbow.
  function buildShirt(keep, cloth, dark, buttonMat, buttonR) {
    keep(new THREE.Mesh(buildShirtGeometry(), cloth));
    const band = Array.from({ length: 25 }, (_, i) => {
      const a = 0.3 + ((Math.PI * 2 - 0.6) * i) / 24;
      return at(a, shirtTop(a) - 0.008, 0.03);
    });
    keep(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(band), 64, 0.014, 6), dark));
    for (const s of [-1, 1]) keep(new THREE.Mesh(projected([[s * 0.04, neck - 0.005], [s * 0.42, shirtTop(0.42) + 0.004], [s * 0.2, neck - 0.1]], 0.044), dark));
    for (let i = 0; i < 4; i++) {
      const y = neck - 0.04 - i * ((neck - 0.04 - WAIST - 0.04) / 3);
      onSurface(keep(new THREE.Mesh(new THREE.CylinderGeometry(buttonR, buttonR, 0.006, 12), buttonMat)), 0, y, 0.031);
    }
    for (const { shoulder } of arms) {
      const cap = keep(new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 12), cloth), shoulder);
      cap.scale.set(1, 0.9, 1);
      const sleeve = keep(new THREE.Mesh(new THREE.CylinderGeometry(0.069, 0.065, 0.24, 16, 1, true), cloth), shoulder);
      sleeve.position.y = -0.12;
      const roll = keep(new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.016, 8, 24), dark), shoulder);
      roll.rotation.x = Math.PI / 2;
      roll.position.y = -0.235;
    }
  }

  const builders = {
    // Light denim western shirt: pearl snaps, pointed pocket flaps, stitched yoke.
    western(keep, parts) {
      const cloth = new THREE.MeshStandardMaterial({ map: denimTexture('#6f93c2'), roughness: 0.9, side: THREE.DoubleSide });
      const dark = new THREE.MeshStandardMaterial({ map: denimTexture('#56789f'), roughness: 0.9, side: THREE.DoubleSide });
      const pearl = new THREE.MeshStandardMaterial({ color: '#f5f0e6', roughness: 0.2, metalness: 0.15 });
      buildShirt(keep, cloth, dark, pearl, 0.01);
      for (const s of [-1, 1]) {
        keep(new THREE.Mesh(projected([[s * 0.2, 0.69], [s * 0.5, 0.69], [s * 0.5, 0.64], [s * 0.35, 0.61], [s * 0.2, 0.64]], 0.036), dark));
        parts.push(stitch([[s * 0.21, 0.6], [s * 0.21, 0.53], [s * 0.49, 0.53], [s * 0.49, 0.6]], { off: 0.033 }));
        onSurface(keep(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.005, 12), pearl)), s * 0.35, 0.625, 0.041);
        parts.push(stitch([[s * 0.06, 0.74], [s * 0.3, 0.71], [s * 0.45, 0.76], [s * 0.85, 0.79], [s * 1.4, 0.81]], { off: 0.03 }));
        parts.push(stitch([[s * 0.035, neck - 0.02], [s * 0.035, WAIST + 0.02]], { off: 0.03 }));
      }
    },
    // Red buffalo-check flannel: dark buttons, square patch pockets with a buttoned flap.
    flannel(keep) {
      const cloth = new THREE.MeshStandardMaterial({ map: plaidTexture('#b8241e'), roughness: 0.95, side: THREE.DoubleSide });
      const dark = new THREE.MeshStandardMaterial({ map: plaidTexture('#8f1a16'), roughness: 0.95, side: THREE.DoubleSide });
      const horn = new THREE.MeshStandardMaterial({ color: '#2a1c14', roughness: 0.4 });
      buildShirt(keep, cloth, dark, horn, 0.009);
      for (const s of [-1, 1]) {
        keep(new THREE.Mesh(projected([[s * 0.2, 0.68], [s * 0.5, 0.68], [s * 0.5, 0.53], [s * 0.2, 0.53]], 0.034), cloth));
        keep(new THREE.Mesh(projected([[s * 0.19, 0.69], [s * 0.51, 0.69], [s * 0.51, 0.645], [s * 0.19, 0.645]], 0.038), dark));
        onSurface(keep(new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.005, 10), horn)), s * 0.35, 0.655, 0.042);
      }
    },
    santiags(keep) {
      const g = santiagGeometries();
      const leather = new THREE.MeshStandardMaterial({ color: '#9a5428', roughness: 0.55, side: THREE.DoubleSide });
      const vamp = new THREE.MeshStandardMaterial({ color: '#5e3219', roughness: 0.5 });
      const sole = new THREE.MeshStandardMaterial({ color: '#2a1a10', roughness: 0.7 });
      const thread = new THREE.MeshStandardMaterial({ color: '#f2d38c', roughness: 0.8 });
      for (const { boot, bootShaft } of legs) {
        keep(new THREE.Mesh(g.upper, vamp), boot);
        keep(new THREE.Mesh(g.sole, sole), boot);
        keep(new THREE.Mesh(g.heel, sole), boot);
        keep(new THREE.Mesh(g.shaft, leather), bootShaft);
        for (const st of g.stitches) keep(new THREE.Mesh(st, thread), bootShaft);
        for (const sx of [-1, 1]) {
          const tab = keep(new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.04, 0.024), vamp), bootShaft);
          tab.position.set(sx * 0.07, 0.205, 0);
        }
      }
    },
    // Leather work boots on the same last as the rubber ones: lower padded shaft, laces up the front,
    // a stitched welt and a lug sole.
    workBoots(keep) {
      const foot = bootFootGeometries();
      const leather = new THREE.MeshStandardMaterial({ color: '#6e4223', roughness: 0.6, side: THREE.DoubleSide });
      const padding = new THREE.MeshStandardMaterial({ color: '#4a2b16', roughness: 0.7 });
      const sole = new THREE.MeshStandardMaterial({ color: '#241710', roughness: 0.85 });
      const welt = new THREE.MeshStandardMaterial({ color: '#c9a46a', roughness: 0.8 });
      const lace = new THREE.MeshStandardMaterial({ color: '#e0cfa4', roughness: 0.9 });
      const shaftGeo = new THREE.LatheGeometry([
        new THREE.Vector2(0.058, -0.02), new THREE.Vector2(0.06, 0.04), new THREE.Vector2(0.063, 0.085),
      ], 20);
      for (const { boot, bootShaft } of legs) {
        keep(new THREE.Mesh(foot.upper, leather), boot);
        keep(new THREE.Mesh(foot.sole, sole), boot);
        keep(new THREE.Mesh(foot.heel, sole), boot);
        keep(new THREE.Mesh(foot.welt, welt), boot);
        keep(new THREE.Mesh(shaftGeo, leather), bootShaft);
        const collar = keep(new THREE.Mesh(new THREE.TorusGeometry(0.063, 0.012, 8, 24), padding), bootShaft);
        collar.rotation.x = Math.PI / 2;
        collar.position.y = 0.085;
        // Criss-cross laces up the front of the shaft and down onto the instep.
        for (let i = 0; i < 4; i++) {
          const y = 0.075 - i * 0.025;
          for (const d of [-1, 1]) {
            const l = keep(new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.04, 4), lace), bootShaft);
            l.position.set(0, y - 0.006, 0.062);
            l.rotation.z = d * 1.1;
          }
        }
        const bow = keep(new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.003, 4, 10), lace), bootShaft);
        bow.position.set(0, 0.092, 0.064);
      }
    },
    // Lumberjack chapka: a suede crown and a thick band of sheepskin round it, the front flap turned
    // up and the ear flaps hanging down over the sides of the head.
    chapka(keep, parts) {
      const c = new THREE.Group();
      const suede = new THREE.MeshStandardMaterial({ map: canvasTexture('#5a3a22'), roughness: 0.95 });
      c.add(new THREE.Mesh(new THREE.LatheGeometry([
        new THREE.Vector2(0.18, 0), new THREE.Vector2(0.185, 0.06), new THREE.Vector2(0.172, 0.12), new THREE.Vector2(0.14, 0.17),
        new THREE.Vector2(0.09, 0.195), new THREE.Vector2(0, 0.205),
      ], 40), suede));
      // Seams across the top of the crown.
      for (const a of [0, Math.PI / 2]) {
        const seam = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.004, 4, 32, Math.PI), new THREE.MeshStandardMaterial({ color: '#3e2716', roughness: 1 }));
        seam.scale.set(1.15, 1.25, 1);
        seam.rotation.y = a;
        seam.position.y = 0.01;
        c.add(seam);
      }
      const sheepskin = new THREE.MeshStandardMaterial({ color: '#cdb48c', roughness: 1 });
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.03, 12, 56), sheepskin);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.01;
      // Front flap turned up against the crown.
      const front = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.215, 0.1, 24, 3, true, -0.75, 1.5), sheepskin);
      front.position.y = 0.065;
      front.rotation.x = -0.12;
      // Ear flaps: soft rounded pads hanging over the sides of the head.
      // Hinged inside the band, they slope out and down so their lower ends hang clear of the head's
      // own long fur (or they would vanish into it).
      const topX = 0.2, topY = 0.02, lowY = -0.21;
      const lowX = surfaceX(hatBase - 0.01 + lowY) + 0.085;
      const flapLen = Math.hypot(lowX - topX, topY - lowY);
      const flaps = [-1, 1].map((s) => {
        const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, flapLen - 0.1, 6, 14), sheepskin);
        f.scale.set(0.5, 1, 1.05);
        f.position.set(s * (topX + lowX) / 2, (topY + lowY) / 2, -0.015);
        f.rotation.z = s * Math.asin((lowX - topX) / flapLen);
        return f;
      });
      c.add(band, front, ...flaps);
      c.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      hat.add(c);
      // Real fur on the sheepskin, like the farmer's own (shell layers lit by the same lights).
      c.updateWorldMatrix(true, true);
      rig.updateWorldMatrix(true, false);
      const rigInv = rig.matrixWorld.clone().invert();
      for (const m of [band, front, ...flaps]) {
        const fur = addFur(m, { length: 0.03, density: 110, spots: false, toBody: rigInv.clone().multiply(m.matrixWorld) });
        fur.material.uniforms.uRoot = { value: new THREE.Color('#b89a70') };
        fur.material.uniforms.uTip = { value: new THREE.Color('#f4e9d2') };
      }
      parts.push(c);
    },
    cowboyHat(keep, parts) {
      const h = createCowboyHat('#ff2a2a');
      hat.add(h);
      parts.push(h);
      parts.hat = h;
    },
  };
  Object.assign(builders, {
    tank(keep) { buildTank(keep); },
    // The torso itself, with its fur, for another figure.
    torso(keep, parts) {
      const t = keep(new THREE.Mesh(buildBodyGeometry(), purple));
      const fur = addFur(t, { length: 0.075, density: 80, spots: false, tank: shoulderPoint() });
      fur.material.uniforms.uRoot = { value: new THREE.Color(colors.root) };
      fur.material.uniforms.uTip = { value: new THREE.Color(colors.tip) };
      bodyFur.push(fur.material);
      parts.fur = fur.material;

    },
    // Cowgirl's western jeans: dark denim tucked into the santiags, a leather belt with a big oval
    // silver buckle, and a suede fringe down the outer seam of each leg.
    jeansWestern(keep) {
      const denim = new THREE.MeshStandardMaterial({ map: denimTexture('#2f4f7f'), roughness: 0.85, side: THREE.DoubleSide });
      const belt = new THREE.MeshStandardMaterial({ color: '#5e3219', roughness: 0.55 });
      const silver = new THREE.MeshStandardMaterial({ color: '#d9dde2', metalness: 0.9, roughness: 0.25 });
      const brass = new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.8, roughness: 0.35 });
      const suede = new THREE.MeshStandardMaterial({ color: '#c9a06a', roughness: 0.9 });
      const legParts = buildTrousers(keep, denim, belt, 0.022);
      const buckle = keep(new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.012, 28), silver));
      onSurface(buckle, 0, WAIST, 0.06);
      buckle.scale.set(1.35, 1, 1);
      const inset = keep(new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.006, 20), brass));
      onSurface(inset, 0, WAIST, 0.068);
      inset.scale.set(1.35, 1, 1);
      // Strands sticking out of the seam and drooping, from the hip down to the boot.
      for (const { side, hip, knee, radius } of legParts) {
        for (const [parent, from, to, n] of [[hip, -0.03, -LEG + 0.02, 12], [knee, -0.04, -LEG + 0.14, 8]]) {
          for (let i = 0; i < n; i++) {
            const y = from + ((to - from) * i) / (n - 1);
            const strand = keep(new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.012, 0.008), suede), parent);
            strand.position.set(side * (radius(parent, y) + 0.02), y - 0.012, 0);
            strand.rotation.z = -side * 0.55;
          }
        }
      }
    },
    // Flannel skirt (with the flannel shirt it reads as a shirt dress) and a leather belt.
    skirtPlaid(keep) {
      const belt = new THREE.MeshStandardMaterial({ color: '#4a2b16', roughness: 0.6 });
      buildSkirt(keep, new THREE.MeshStandardMaterial({ map: plaidTexture('#b8241e'), roughness: 0.95, side: THREE.DoubleSide }), belt, 0.022);
      const buckle = keep(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.012), new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.8, roughness: 0.35 })));
      buckle.position.copy(at(0, WAIST + 0.025, 0.06));
    },
    // Denim overalls over the tank top: trousers tucked into the boots with a patch on one knee, a bib
    // with a pocket, straps over the shoulders.
    overalls(keep, parts) {
      const denim = new THREE.MeshStandardMaterial({ map: denimTexture('#4a73a6'), roughness: 0.85, side: THREE.DoubleSide });
      const legParts = buildTrousers(keep, denim, denimLight);
      const knee = legParts.find((l) => l.side > 0).knee;
      const kneePatch = keep(new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.008), new THREE.MeshStandardMaterial({ map: plaidTexture('#d23b2f'), roughness: 0.95 })), knee);
      kneePatch.position.set(0, -0.01, 0.076);
      kneePatch.rotation.z = 0.15;
      const bibTop = 0.7;
      keep(new THREE.Mesh(projected([[-0.42, WAIST], [0.42, WAIST], [0.36, bibTop], [-0.36, bibTop]], 0.045), denim));
      keep(new THREE.Mesh(projected([[-0.17, 0.62], [0.17, 0.62], [0.17, 0.54], [0, 0.52], [-0.17, 0.54]], 0.05), denimLight));
      parts.push(stitch([[-0.33, bibTop - 0.012], [0.33, bibTop - 0.012]], { off: 0.048 }));
      const brass = new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.8, roughness: 0.35 });
      for (const s of [-1, 1]) {
        onSurface(keep(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12), brass)), s * 0.3, bibTop - 0.03, 0.05);
        // Strap from the bib corner up over the shoulder and down the back to the waist.
        const pts = [[s * 0.3, bibTop - 0.02, 0.05], [s * 0.5, 0.8, 0.045], [s * 1.2, 0.86, 0.04], [s * 2.3, 0.78, 0.04], [s * 2.75, WAIST + 0.03, 0.045]];
        keep(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([a, y, o]) => at(a, y, o))), 40, 0.014, 6), denim));
      }
    },
    // Triangle scarf (see SCARF): the draped triangle with soft folds and a light hem, a rolled band
    // round the neck, and at the back a knot with two short pointed ends hanging from it.
    scarf(keep, parts) {
      const cloth = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
      const hem = new THREE.MeshStandardMaterial({ color: '#f4efe4', roughness: 0.85 });
      const { off, point, half } = SCARF;
      // A cloth patch laid over the body: fn(u in -1..1, t in 0..1) gives (angle, height, offset).
      const drape = (rows, cols, fn) => {
        const pos = [], uv = [], idx = [];
        for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
          const [a, y, o] = fn((c / cols) * 2 - 1, r / rows);
          const v = at(a, y, o);
          pos.push(v.x, v.y, v.z);
          // Roughly metres across and down, so the print is not stretched round the neck.
          uv.push(a * 0.15, y);
        }
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const i = r * (cols + 1) + c, j = i + cols + 1;
          idx.push(i, j, i + 1, i + 1, j, j + 1);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        return geo;
      };
      // Hangs a little further off the chest towards the point, in folds fanning down from the neck.
      const front = (u, t) => {
        const a = u * half * (1 - t * 0.97);
        const top = scarfEdge(a);
        return [a, top - (top - point) * t, off + 0.012 * t + 0.006 * Math.sin(u * 8.5) * t * (1 - t) * 2];
      };
      keep(new THREE.Mesh(drape(14, 20, front), cloth));
      for (const side of [-1, 1]) {
        const rim = Array.from({ length: 15 }, (_, r) => {
          const [a, y, o] = front(side * 0.97, r / 14);
          return at(a, y, o + 0.003);
        });
        keep(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim), 32, 0.004, 4), hem));
      }
      // Rolled band round the neck.
      const band = Array.from({ length: 40 }, (_, i) => {
        const a = (i / 40) * Math.PI * 2;
        return at(a, scarfEdge(a) - 0.018, off - 0.008);
      });
      keep(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(band, true), 80, 0.024, 8, true), cloth));
      // Knot at the nape and the two ends hanging from it, spreading apart.
      const nape = scarfEdge(Math.PI) - 0.02;
      const knot = keep(new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), cloth));
      knot.position.copy(at(Math.PI, nape, off + 0.015));
      knot.scale.set(1.3, 0.85, 1);
      for (const side of [-1, 1]) {
        keep(new THREE.Mesh(drape(6, 6, (u, t) => [Math.PI + side * (0.05 + 0.2 * t) + u * 0.09 * (1 - t), nape - 0.01 - 0.12 * t, off + 0.012 + 0.012 * t]), cloth));
      }
      parts.cloth = cloth;
    },
  });
  // Hair, made like the eyebrows: soft blobby locks with short brown fur on them.
  const hairRoot = new THREE.Color('#2e1a10'), hairTip = new THREE.Color('#9a6a44');
  // A lock from a chain of spheres [x, y, z, r] (rig space), or from any distance function `sdf`
  // within [min, max].
  function hairLock(keep, { spheres, sdf, min, max, k = 0.04 }) {
    if (spheres) {
      min = [0, 1, 2].map((i) => Math.min(...spheres.map((s) => s[i] - s[3])));
      max = [0, 1, 2].map((i) => Math.max(...spheres.map((s) => s[i] + s[3])));
      sdf = (x, y, z) => {
        let d = Infinity;
        for (const [sx, sy, sz, r] of spheres) d = smin(d, Math.hypot(x - sx, y - sy, z - sz) - r, k);
        return d;
      };
    }
    const center = min.map((v, i) => (v + max[i]) / 2);
    const half = Math.max(...max.map((v, i) => v - min[i])) / 2 + 0.03;
    const geo = buildSdfGeometry(sdf, center, half, Math.round(THREE.MathUtils.clamp(half * 260, 28, 84)));
    geo.translate(-center[0], -center[1], -center[2]);
    const mesh = keep(new THREE.Mesh(geo, hairMat));
    mesh.position.set(...center);
    const fur = addFur(mesh, { length: 0.026, density: 140, spots: false, toBody: new THREE.Matrix4().makeTranslation(...center) });
    fur.material.uniforms.uRoot = { value: hairRoot };
    fur.material.uniforms.uTip = { value: hairTip };
    return mesh;
  }
  // Back of the head (rig space z) at height y.
  const backZ = (y) => {
    let lo = bend(y), hi = lo - 0.6;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (bodySdf(0, y, mid) > 0) hi = mid; else lo = mid; }
    return lo;
  };
  // Locks hanging from the head (braids, long hair, ponytail) sit this far out, clear of the hair.
  const HAIR_OFF = 0.07;
  // The scalp hair: up into the hat's crown, but outside the crown only as high as just under the
  // brim (tilted with the hat: hat.rotation.z, +x side up).
  const crownAxisZ = bend(hatBase) + 0.03;
  const underBrim = (x) => hatBase - 0.035 + Math.tan(0.1) * x;
  Object.assign(builders, {
    // Hair over the whole scalp, from a hairline above the brows round to the nape (see HAIR in addFur).
    hairCap(keep) {
      const hatLimit = (x, y, z) => Math.min(y - underBrim(x), Math.hypot(x, z - crownAxisZ) - 0.155);
      const sdf = (x, y, z) => smax(smax(smax(bodySdf(x, y, z) - 0.03, HAIR.nape - y, 0.03),
        z - bend(y) - HAIR.front - Math.max(0, y - HAIR.line) * 3, 0.03), hatLimit(x, y, z), 0.01);
      hairLock(keep, { sdf, min: [-0.28, 0.88, -0.32], max: [0.28, topY() + 0.06, 0.2] });
    },
    // Farmgirl: two plaited braids from behind the ears, over the shoulders, tied with red ribbons.
    hairBraids(keep) {
      const ribbon = new THREE.MeshStandardMaterial({ color: '#d23b2f', roughness: 0.6 });
      for (const s of [-1, 1]) {
        // From behind the ear, out over the shoulder's fur and down onto the front of the chest;
        // the plait alternates from side to side along it.
        const path = new THREE.CatmullRomCurve3([[0.19, 0.97, -0.05], [0.28, 0.86, 0.02], [0.29, 0.74, 0.11], [0.25, 0.6, 0.19]]
          .map(([x, y, z]) => new THREE.Vector3(s * x, y, z)));
        const n = 16, spheres = [];
        for (let i = 0; i < n; i++) {
          const t = i / (n - 1), p = path.getPointAt(t), tan = path.getTangentAt(t);
          const side = new THREE.Vector3(-tan.y, tan.x, 0).normalize().multiplyScalar(i % 2 ? 0.016 : -0.016);
          spheres.push([p.x + side.x, p.y + side.y, p.z + 0.01 * (i % 2), 0.047 - 0.015 * t]);
        }
        hairLock(keep, { spheres, k: 0.018 });
        const end = path.getPointAt(1);
        const [ex, ey, ez] = [end.x, end.y, end.z];
        const tie = keep(new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.01, 6, 14), ribbon));
        tie.position.set(ex, ey - 0.03, ez);
        tie.rotation.x = Math.PI / 2;
        for (const d of [-1, 1]) {
          const loop = keep(new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.007, 5, 10), ribbon));
          loop.position.set(ex + d * 0.025, ey - 0.03, ez + 0.03);
        }
        // Loose tuft below the ribbon.
        hairLock(keep, { spheres: [[ex, ey - 0.06, ez, 0.03], [ex, ey - 0.1, ez + 0.005, 0.022]], k: 0.03 });
      }
    },
    // Cowgirl: long wavy hair falling down the back from under the hat.
    hairLong(keep) {
      const spheres = [];
      for (const lx of [-0.15, -0.075, 0, 0.075, 0.15]) {
        for (let i = 0; i < 9; i++) {
          const t = i / 8;
          const y = 1.0 - t * 0.34;
          const z = Math.min(backZ(Math.max(y, 0.62)), -0.12) - HAIR_OFF + 0.02 - 0.02 * t;
          spheres.push([lx * (1 + 0.25 * t) + 0.02 * Math.sin(t * 9 + lx * 20), y, z - Math.abs(lx) * 0.1 * (1 - t), 0.065 - 0.015 * t]);
        }
      }
      hairLock(keep, { spheres, k: 0.05 });
    },
    // Lumberjill: a ponytail gathered at the back of the head under the chapka, with a hair tie.
    hairPony(keep) {
      const z0 = backZ(0.97) - HAIR_OFF;
      const spheres = [];
      for (let i = 0; i < 10; i++) {
        const t = i / 9;
        spheres.push([0.02 * Math.sin(t * 5), 0.97 - 0.3 * t + 0.04 * Math.sin(t * Math.PI), z0 - 0.04 - 0.06 * Math.sin(t * Math.PI * 0.8), 0.05 - 0.025 * t + 0.012 * Math.sin(t * Math.PI)]);
      }
      hairLock(keep, { spheres, k: 0.04 });
      const tie = keep(new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.012, 6, 16), new THREE.MeshStandardMaterial({ color: '#2f6b44', roughness: 0.7 })));
      tie.position.set(0, 0.975, z0 - 0.035);
    },
  });

  // Flared skirt from the waist to above the knees, gently pleated, fitted to the figure being built
  // (half width, front and back at the waist), with a band round its top. Returns the hem.
  function buildSkirt(keep, cloth, bandMat, bandR = 0.016) {
    const top = WAIST + 0.025, hem = 0.13, rings = 10, segs = 56;
    let back = bend(top), lo = back, hi = back - 0.6;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (bodySdf(0, top, mid) > 0) hi = mid; else lo = mid; }
    back = lo;
    const half = surfaceX(top) + 0.03, front = surfaceZ(0, top) + 0.03, zc = bend(top);
    const pos = [], uv = [], idx = [], ring = [];
    for (let r = 0; r <= rings; r++) {
      const t = r / rings, y = top - (top - hem) * t;
      const out = 0.12 * t ** 1.2;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2, sa = Math.sin(a), ca = Math.cos(a);
        const pleat = 1 + 0.06 * t * Math.sin(a * 14);
        const x = sa * (half + out) * pleat;
        const z = zc + ca * ((ca > 0 ? front - zc : zc - back) + out) * pleat;
        pos.push(x, y, z);
        uv.push(i / segs * 4, y * 1.5);
        if (r === rings && i < segs && i % 2 === 0) ring.push({ x, z, a });
      }
    }
    for (let r = 0; r < rings; r++) for (let i = 0; i < segs; i++) {
      const a = r * (segs + 1) + i, b = a + segs + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    keep(new THREE.Mesh(geo, cloth));
    const waist = Array.from({ length: segs }, (_, i) => {
      const a = (i / segs) * Math.PI * 2, ca = Math.cos(a);
      return new THREE.Vector3(Math.sin(a) * half, top, zc + ca * (ca > 0 ? front - zc : zc - back));
    });
    keep(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(waist, true), 96, bandR, 6, true), bandMat));
    return { y: hem, ring };
  }

  // Long trousers for the figure being built: the shorts shell round the hips with a waistband, then
  // a tube on each thigh and shin (so they bend at the knee) ending inside the boots. They sit just
  // outside the leg fur and narrow enough at the bottom to fit every boot shaft.
  const PANTS = { top: 0.078, knee: 0.07, kneeCap: 0.074, ankle: 0.066, end: -LEG + 0.1 };
  function buildTrousers(keep, cloth, bandMat, bandR = 0.017) {
    keep(new THREE.Mesh(buildShortsGeometry(), cloth));
    const band = new THREE.CatmullRomCurve3(ring(WAIST, 0.036).map(([a, y]) => at(a, y, 0.036)), true);
    keep(new THREE.Mesh(new THREE.TubeGeometry(band, 80, bandR, 8, true), bandMat));
    return legs.map(({ hip, knee, side }) => {
      const thigh = keep(new THREE.Mesh(new THREE.CylinderGeometry(PANTS.top, PANTS.knee, LEG + 0.02, 22, 1, true), cloth), hip);
      thigh.position.y = (0.02 - LEG) / 2;
      keep(new THREE.Mesh(new THREE.SphereGeometry(PANTS.kneeCap, 18, 14), cloth), knee);
      const shin = keep(new THREE.Mesh(new THREE.CylinderGeometry(PANTS.knee, PANTS.ankle, -PANTS.end, 20, 1, true), cloth), knee);
      shin.position.y = PANTS.end / 2;
      // Cloth radius at height y on the thigh (parent hip) or the shin (parent knee).
      const radius = (parent, y) => (parent === hip
        ? PANTS.top + (PANTS.knee - PANTS.top) * ((0.02 - y) / (LEG + 0.02))
        : PANTS.knee + (PANTS.ankle - PANTS.knee) * (y / PANTS.end));
      return { side, hip, knee, radius };
    });
  }

  // A small bag hung from the belt, behind the left hip: off the fur, and clear of the axe on the right.
  // Its parts are merged per material: every mesh here is one more draw call per farmer, and there
  // can be ten farmers.
  // fill(add): add(material, geometry, [x, y, z], [rx, ry, rz], [sx, sy, sz]) in the bag's own frame
  // (x across, y up, z out from the hip); returns the belt loops' material.
  const PACK_AT = 2.35, PACK_SIZE = 0.6;
  function buildPack(keep, fill) {
    const out = at(PACK_AT, WAIST, 1).sub(at(PACK_AT, WAIST, 0)).setY(0).normalize();
    const up = new THREE.Vector3(0, 1, 0);
    const frame = new THREE.Matrix4().makeBasis(up.clone().cross(out), up, out).setPosition(at(PACK_AT, WAIST, 0.035))
      .scale(new THREE.Vector3(PACK_SIZE, PACK_SIZE, PACK_SIZE)).multiply(new THREE.Matrix4().makeTranslation(0, -0.17, 0));
    const byMat = new Map();
    const local = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const put = (mat, geo, m) => {
      const g = geo.index ? geo.toNonIndexed() : geo;
      g.applyMatrix4(m);
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat).push(g);
    };
    const add = (mat, geo, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) =>
      put(mat, geo, local.compose(new THREE.Vector3(...p), q.setFromEuler(e.set(...r)), new THREE.Vector3(...s)).premultiply(frame));
    const strapMat = fill(add);
    for (const side of [-1, 1]) add(strapMat, new THREE.BoxGeometry(0.035, 0.12, 0.014), [side * 0.07, 0.15, 0.004]);
    for (const [mat, geos] of byMat) keep(new THREE.Mesh(mergeGeometries(geos), mat));
  }
  const brassMat = new THREE.MeshStandardMaterial({ color: '#c9a24a', roughness: 0.35, metalness: 0.6 });
  // Two straps down the flap, each with its buckle.
  function packBuckles(add, strap, z, top, length) {
    for (const s of [-1, 1]) {
      add(strap, new THREE.BoxGeometry(0.022, length, 0.008), [s * 0.07, top - length / 2, z]);
      add(brassMat, new THREE.BoxGeometry(0.032, 0.024, 0.01), [s * 0.07, top - length * 0.7, z + 0.004]);
    }
  }
  Object.assign(builders, {
    // Farm rucksack: sand canvas, a darker flap and front pocket, leather straps.
    packCanvas(keep) {
      buildPack(keep, (add) => {
        const canvas = new THREE.MeshStandardMaterial({ map: sharedTexture('canvas#b9a476', () => canvasTexture('#b9a476')), roughness: 0.95 });
        const dark = new THREE.MeshStandardMaterial({ map: sharedTexture('canvas#8f7a52', () => canvasTexture('#8f7a52')), roughness: 0.95 });
        const leather = new THREE.MeshStandardMaterial({ color: '#6e3b1a', roughness: 0.55 });
        add(canvas, new RoundedBoxGeometry(0.27, 0.27, 0.13, 3, 0.045), [0, 0, 0.05]);
        add(dark, new RoundedBoxGeometry(0.28, 0.12, 0.14, 3, 0.045), [0, 0.085, 0.052]);
        add(dark, new RoundedBoxGeometry(0.15, 0.1, 0.05, 2, 0.02), [0, -0.065, 0.118]);
        packBuckles(add, leather, 0.123, 0.12, 0.13);
        return leather;
      });
    },
    // Saddle-leather satchel: the flap comes most of the way down, closed by two buckled straps.
    packLeather(keep) {
      buildPack(keep, (add) => {
        const leather = new THREE.MeshStandardMaterial({ color: '#9a5428', roughness: 0.5 });
        const dark = new THREE.MeshStandardMaterial({ color: '#5e3219', roughness: 0.5 });
        add(leather, new RoundedBoxGeometry(0.26, 0.24, 0.11, 3, 0.035), [0, 0, 0.045]);
        add(dark, new RoundedBoxGeometry(0.27, 0.17, 0.12, 3, 0.035), [0, 0.042, 0.047]);
        packBuckles(add, leather, 0.109, 0.1, 0.17);
        return dark;
      });
    },
    // Woodsman's pack: dark green canvas with a rolled check blanket strapped on top.
    packBedroll(keep) {
      buildPack(keep, (add) => {
        const canvas = new THREE.MeshStandardMaterial({ map: sharedTexture('canvas#3f5a3a', () => canvasTexture('#3f5a3a')), roughness: 0.95 });
        const dark = new THREE.MeshStandardMaterial({ map: sharedTexture('canvas#2f4530', () => canvasTexture('#2f4530')), roughness: 0.95 });
        const blanket = new THREE.MeshStandardMaterial({ map: sharedTexture('blanket', () => plaidTexture('#b8241e')), roughness: 1 });
        const leather = new THREE.MeshStandardMaterial({ color: '#4a2b16', roughness: 0.6 });
        add(canvas, new RoundedBoxGeometry(0.25, 0.22, 0.12, 3, 0.04), [0, -0.03, 0.05]);
        add(dark, new RoundedBoxGeometry(0.26, 0.09, 0.13, 3, 0.04), [0, 0.04, 0.052]);
        add(blanket, new THREE.CapsuleGeometry(0.052, 0.24, 6, 14), [0, 0.125, 0.055], [0, 0, Math.PI / 2]);
        for (const s of [-1, 1]) add(leather, new THREE.TorusGeometry(0.055, 0.008, 6, 20), [s * 0.085, 0.125, 0.055], [0, Math.PI / 2, 0]);
        return leather;
      });
    },
    // Wicker creel, a checked cloth tucked over what is in it.
    packWicker(keep) {
      buildPack(keep, (add) => {
        const weave = sharedTexture('wicker', () => { const t = canvasTexture('#c79a4e'); t.repeat.set(10, 6); return t; });
        const wicker = new THREE.MeshStandardMaterial({ map: weave, roughness: 0.9, side: THREE.DoubleSide });
        const cloth = new THREE.MeshStandardMaterial({ map: sharedTexture('creelCloth', () => bandanaTexture('#d23b2f')), roughness: 0.9 });
        const leather = new THREE.MeshStandardMaterial({ color: '#6e3b1a', roughness: 0.55 });
        const squash = [1, 1, 0.72], z = 0.085;
        add(wicker, new THREE.LatheGeometry([[0, -0.14], [0.1, -0.14], [0.115, -0.06], [0.135, 0.12]].map(([r, y]) => new THREE.Vector2(r, y)), 28), [0, 0, z], [0, 0, 0], squash);
        add(wicker, new THREE.TorusGeometry(0.135, 0.012, 6, 28), [0, 0.12, z], [Math.PI / 2, 0, 0], [1, 0.72, 1]);
        add(cloth, new THREE.SphereGeometry(0.125, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), [0, 0.1, z], [0, 0, 0], [1, 0.35, 0.72]);
        return leather;
      });
    },
  });

  // Pieces shaped on the body exist once per figure.
  const SHAPED = new Set(['torso', 'tank', 'shorts', 'western', 'flannel', 'jeansWestern', 'skirtPlaid', 'overalls', 'scarf', 'packCanvas', 'packLeather', 'packBedroll', 'packWicker']);
  const pieceKey = (name, body) => (SHAPED.has(name) ? `${name}@${body}` : name);
  const pieces = { 'torso@m': [torso], 'tank@m': farmerTop, 'shorts@m': shortsParts, rubber: farmerBoots, straw: [strawHat] };
  Object.values(pieces).forEach(mergeParts);
  function piece(name, body) {
    const key = pieceKey(name, body);
    if (!pieces[key]) {
      const parts = [];
      withBody(body, () => builders[name](keepIn(parts), parts));
      mergeParts(parts);
      pieces[key] = parts;
    }
    return pieces[key];
  }
  // Shorts are the same garment in another cloth.
  const shortsCloth = {
    denim: [denimMat.map, denimLight.map],
    canvas: null,
  };

  // Animation state.
  const dust = createDust(), breath = createBreath();
  // climb: how steep the way up is while holding the wagon; slipW: boots skidding against a wagon that will not move.
  let climb = 0, slipW = 0, realSpeed = 0, breathIn = 0;
  const lastAt = new THREE.Vector3(NaN, 0, 0), breathDir = new THREE.Vector3();
  let t = 0, walk = 0, phase = 0, gaitW = 0, lookTimer = 1, squash = 0, squashVel = 0;
  const bodyInvM = new THREE.Matrix4(), footV = new THREE.Vector3();

  // Two-bone arm IK towards world-space hand targets, blended over the animated pose by `weight`.
  const ARM = 0.27;
  const ikT = [new THREE.Vector3(), new THREE.Vector3()], ikA = new THREE.Vector3(), ikF = new THREE.Vector3();
  const ikN = new THREE.Vector3(), ikX = new THREE.Vector3(), ikY = new THREE.Vector3(), ikZ = new THREE.Vector3();
  const ikM = new THREE.Matrix4(), ikQ = new THREE.Quaternion(), ikHold = new THREE.Vector3(), ikU = new THREE.Vector3();
  const rightArm = arms.find((a) => a.side < 0), leftArm = arms.find((a) => a.side > 0);
  function reachFor(targets, weight, pulling) {
    rig.updateWorldMatrix(true, false);
    targets.forEach((p, i) => rig.worldToLocal(ikT[i].copy(p)));
    // Match each target to the arm on its side.
    if (ikT[0].x > ikT[1].x) ikT.reverse();
    arms.forEach((arm) => solveArm(arm, arm.side < 0 ? ikT[0] : ikT[1], weight, pulling));
  }
  // One arm towards a target in body space.
  function solveArm({ shoulder, elbow, side }, target, weight, pulling) {
    {
      const T = ikU.copy(target).sub(shoulder.position);
      const d = Math.min(T.length(), ARM * 2 - 1e-3);
      const u = T.normalize();
      // Elbows point down and out when pushing, back and out when pulling.
      ikN.set(side * 0.7, pulling ? -0.2 : -1, pulling ? -0.8 : -0.2);
      ikN.addScaledVector(u, -ikN.dot(u)).normalize();
      const alpha = Math.acos(d / (2 * ARM));
      ikA.copy(u).multiplyScalar(Math.cos(alpha)).addScaledVector(ikN, Math.sin(alpha));
      // Forearm from the elbow to the hand.
      ikF.copy(u).multiplyScalar(d).addScaledVector(ikA, -ARM).normalize();
      // Shoulder frame: -y along the upper arm, +z the side the forearm folds towards.
      ikY.copy(ikA).negate();
      ikZ.copy(ikF).addScaledVector(ikA, -ikF.dot(ikA));
      if (ikZ.lengthSq() < 1e-8) ikZ.set(0, 0, 1).addScaledVector(ikA, -ikA.z);
      ikZ.normalize();
      ikX.crossVectors(ikY, ikZ);
      ikQ.setFromRotationMatrix(ikM.makeBasis(ikX, ikY, ikZ));
      shoulder.quaternion.slerp(ikQ, weight);
      elbow.rotation.x = THREE.MathUtils.lerp(elbow.rotation.x, -Math.acos(THREE.MathUtils.clamp(ikA.dot(ikF), -1, 1)), weight);
    }
  }
  const look = new THREE.Vector2(), lookTarget = new THREE.Vector2();
  let wasGrounded = true, eyeWide = 1, air = 0;
  let happyTimer = 4, joy = 0, flipT = 1, flipDir = 1, dizzy = 0;
  // Victory: hat off and twirled round above the head, cowboy style.
  let cheerT = 0, cheerW = 0, hatSpin = 0, hasHair = false;
  const hatHand = new THREE.Vector3();
  // Waving hello: the right hand up beside the head, the forearm rocking from the elbow.
  const WAVE_TIME = 2.4;
  let waveT = 0, waveW = 0;
  let pushW = 0, pullW = 0, ropeW = 0, crankW = 0, crankA = 0, drinkW = 0, torchW = 0, strain = 0, axeW = 0, chopW = 0, carryW = 0;
  // Axe poses along the swing: carried low, wound up over the right shoulder, struck into a trunk.
  const AXE_POSES = {
    rest: { p: new THREE.Vector3(-0.5, 0.42, 0.24), r: new THREE.Euler(1.15, 0, 0.25) },
    up: { p: new THREE.Vector3(-0.32, 0.98, -0.02), r: new THREE.Euler(-0.7, 0.2, 0.5) },
    hit: { p: new THREE.Vector3(-0.1, 0.8, 0.42), r: new THREE.Euler(1.95, -0.2, 0.1) },
  };
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  function poseAxe(a, b, k) {
    axeSpot.position.lerpVectors(AXE_POSES[a].p, AXE_POSES[b].p, k);
    axeSpot.quaternion.slerpQuaternions(qa.setFromEuler(AXE_POSES[a].r), qb.setFromEuler(AXE_POSES[b].r), k);
  }

  // pose: 'push' (hands on the wagon in front) or 'pull' (gripping the drawbar behind), effort 0..1,
  // dir -1 when the feet walk backwards (dragged by the wagon).
  // hands: two world-space points the palms reach for while holding the wagon.
  // torch: holding a torch up in the right hand.
  // axe: holding the axe; chop: progress 0..1 through a swing (null when not chopping).
  // carry: a plank in both hands.
  // floor: lowest height the boots may step down to (null: wherever the ground is).
  function update(dt, { speed = 0, grounded = true, sprint = false, verticalSpeed = 0, pose = null, effort = 0, dir = 1, hands = null, torch = false, axe = false, chop = null, carry = false, floor = null, crank = null }) {
    torchW = THREE.MathUtils.damp(torchW, torch ? 1 : 0, 8, dt);
    axeW = THREE.MathUtils.damp(axeW, axe ? 1 : 0, 10, dt);
    chopW = THREE.MathUtils.damp(chopW, chop !== null ? 1 : 0, 14, dt);
    carryW = THREE.MathUtils.damp(carryW, carry ? 1 : 0, 10, dt);
    // Wind up slowly, strike fast, then pull the blade back out.
    if (chop === null) poseAxe('rest', 'rest', 0);
    else if (chop < 0.55) poseAxe('rest', 'up', THREE.MathUtils.smoothstep(chop, 0, 0.55));
    else if (chop < 0.7) poseAxe('up', 'hit', ((chop - 0.55) / 0.15) ** 2);
    else poseAxe('hit', 'rest', THREE.MathUtils.smoothstep(chop, 0.8, 1));
    t += dt;
    pushW = THREE.MathUtils.damp(pushW, pose === 'push' ? 1 : 0, 8, dt);
    pullW = THREE.MathUtils.damp(pullW, pose === 'pull' ? 1 : 0, 8, dt);
    ropeW = THREE.MathUtils.damp(ropeW, pose === 'rope' ? 1 : 0, 8, dt);
    crankW = THREE.MathUtils.damp(crankW, pose === 'crank' ? 1 : 0, 8, dt);
    // Where the handle is on its turn; a farmer seen from afar just turns with their effort.
    crankA = crank ?? crankA + dt * 7 * effort;
    drinkW = THREE.MathUtils.damp(drinkW, pose === 'drink' ? 1 : 0, 9, dt);
    strain = THREE.MathUtils.damp(strain, pose ? effort : 0, 5, dt);
    // How hard the work is gets read off the world here, not sent over the network, so every farmer
    // on every screen shows it: the slope under them, and whether they are getting anywhere.
    const fwdX = Math.sin(root.rotation.y), fwdZ = Math.cos(root.rotation.y), px = root.position.x, pz = root.position.z;
    const onWagon = pose === 'push' || pose === 'pull';
    const rise = onWagon ? (surfaceHeight(px + fwdX, pz + fwdZ, root.position.y + 0.5) - surfaceHeight(px - fwdX, pz - fwdZ, root.position.y + 0.5)) / 2 * dir : 0;
    climb = THREE.MathUtils.damp(climb, THREE.MathUtils.clamp(rise / 0.18, 0, 1) * Math.min(1, effort), 4, dt);
    const moved = lastAt.x === lastAt.x && dt > 0 ? Math.hypot(px - lastAt.x, pz - lastAt.z) / dt : 0;
    lastAt.copy(root.position);
    realSpeed = THREE.MathUtils.damp(realSpeed, Math.min(moved, 12), 10, dt);
    slipW = THREE.MathUtils.damp(slipW, onWagon && effort > 0.5 && realSpeed < 0.25 ? 1 : 0, 6, dt);
    // Out of breath when sprinting or heaving: a puff from the mouth, plain to see in cold air.
    breath.update(dt, root.parent);
    if (Math.max(sprint && speed > 3 ? 1 : 0, strain * (0.35 + 0.65 * climb), slipW * 0.8) > 0.5) {
      breathIn -= dt;
      if (breathIn <= 0) { breathIn = 0.6; breath.puff(mouth, breathDir.set(fwdX, 0.3, fwdZ)); }
    } else breathIn = Math.min(breathIn, 0.15);
    dizzy = Math.max(0, dizzy - dt);
    const holding = pushW + pullW + ropeW + crankW;
    dust.update(dt, root.parent);
    const moving = speed > 0.3;
    const gait = Math.min(1, speed / 4);
    air = THREE.MathUtils.damp(air, grounded ? 0 : 1, 10, dt);
    gaitW = THREE.MathUtils.damp(gaitW, moving && grounded ? 1 : 0, 8, dt);

    // Gait: cadence rises gently with speed; the stance (foot planted) covers exactly the ground travelled,
    // so boots never slide. Short stance = running with a flight phase.
    const freq = THREE.MathUtils.lerp(1.5, 2.8, Math.min(1, speed / 8));
    const stance = Math.min(0.62, THREE.MathUtils.lerp(0.55, 0.85, Math.min(1, speed / 8)) * freq / Math.max(speed, 1e-3));
    const stride = stance * speed / freq;
    const run = THREE.MathUtils.clamp((0.5 - stance) / 0.25, 0, 1);
    phase = (phase + dt * freq * Math.min(1, speed / 0.6)) % 1;
    walk = phase * Math.PI * 2;

    // Squash & stretch: stretch while rising, squash on landing, springy recovery.
    if (grounded && !wasGrounded) {
      squashVel -= 3.2 * Math.min(1, Math.abs(verticalSpeed) / 6 + 0.4);
      legs.forEach(({ ankle }) => dust.puff(ankle, Math.min(1.6, 0.6 + Math.abs(verticalSpeed) * 0.12)));
    }
    wasGrounded = grounded;
    const target = grounded ? 0 : THREE.MathUtils.clamp(verticalSpeed * 0.035, -0.12, 0.15);
    squashVel += (target - squash) * 160 * dt - squashVel * 14 * dt;
    squash += squashVel * dt;
    const breathe = Math.sin(t * 2.2) * 0.015 * (1 - gait);
    const sy = 1 + squash + breathe;
    body.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));

    // Body rolls onto the planted leg; walking peaks over the planted foot, running dips on it and floats between steps.
    const step = Math.cos(walk);
    const settle = Math.cos(4 * Math.PI * (phase - stance / 2));
    body.rotation.z = Math.cos(2 * Math.PI * (phase - stance / 2)) * 0.08 * gaitW
      + Math.sin(t * 7) * 0.12 * Math.min(1, dizzy)
      // Waving: a slight tilt away from the raised arm.
      + 0.04 * waveW;
    // Somersault on double jump (backwards when knocked over), pivoting around the belly rather than the feet.
    flipT = Math.min(1, flipT + dt / 0.5);
    const flipA = flipT < 1 ? flipDir * Math.PI * 2 * (1 - (1 - flipT) ** 2) : 0;
    // Leaning into the wagon, harder with effort.
    // Pushers lean their weight into the tailgate; pullers stay fairly upright so their hands reach the bar behind.
    body.rotation.x = (0.04 + run * 0.08) * gaitW + pushW * (0.16 + 0.1 * strain + 0.15 * climb) + pullW * (0.06 + 0.06 * strain + 0.1 * climb)
      // Hauling on a rope: sitting back against it.
      - ropeW * (0.1 + 0.22 * strain)
      // Cranking: the back rocks forward as the handle goes away (sin > 0) and down, so the fists stay on it.
      + crankW * (0.34 + 0.24 * Math.sin(crankA) - 0.06 * Math.cos(crankA) + 0.06 * strain)
      // Drinking: head tipped back.
      - drinkW * 0.16 + flipA
      // Chopping: rocking back on the wind-up and over into the blow; a plank's weight pulls back a touch.
      + (chop === null ? 0 : (chop < 0.55 ? -0.12 * Math.sin(chop / 0.55 * Math.PI / 2) : chop < 0.7 ? 0.18 : 0.18 * (1 - THREE.MathUtils.smoothstep(chop, 0.7, 1)))) * chopW
      - carryW * 0.05;
    // Legs are nearly straight at full height, so even a few centimetres of dip bends the knees a lot.
    body.position.y = (settle * THREE.MathUtils.lerp(0.02, -0.04, run) - 0.03 - 0.03 * run) * gaitW - 0.008
      + FLIP_PIVOT * (1 - Math.cos(flipA))
      // Knees bent at the winch, dipping as the handle goes down.
      - crankW * (0.05 - 0.035 * Math.cos(crankA))
      // Getting low to shove uphill.
      - (pushW + pullW) * 0.04 * climb;
    body.position.z = -FLIP_PIVOT * Math.sin(flipA);
    // Straining against a wagon that will not budge: a little shudder.
    body.position.x = Math.sin(t * 55) * 0.006 * Math.max(strain * Math.max(0, 1 - speed / 0.6), slipW);
    body.updateMatrix();
    bodyInvM.copy(body.matrix).invert();

    // Feet: pick where each boot should be on the ground, then bend hip and knee (2-bone IK) to reach it.
    // Heel strike, a flat stance, then the heel peels off and the boot rolls over its toe.
    legs.forEach((leg) => {
      const { hip, knee, ankle, side } = leg;
      const p = (phase + (side > 0 ? 0.5 : 0)) % 1;
      // Heel just struck the ground (phase wrapped): a little puff of dust.
      // More of it off bare earth and stones than off the meadow.
      if (p < leg.lastP && gaitW > 0.6 && grounded) {
        const dusty = Math.max(aridGround(px, pz), rockyGround(px, pz), roughness(px, pz), 0.12);
        dust.puff(ankle, (0.6 + run * 0.6) * (0.7 + 0.6 * dusty));
      }
      // The planted boot loses its hold and scrapes back.
      const skidAt = stance * 0.55;
      if (leg.lastP < skidAt && p >= skidAt && slipW > 0.5) dust.puff(ankle, 0.9);
      leg.lastP = p;
      const skid = dir * slipW * 0.12;
      const heelStrike = THREE.MathUtils.lerp(-0.32, -0.12, run), toeOff = THREE.MathUtils.lerp(0.55, 0.8, run);
      let fz, lift, pitch;
      if (p < stance) {
        const u = p / stance;
        fz = stride * (0.5 - u) * dir - skid * THREE.MathUtils.smoothstep(u, 0.55, 1);
        lift = 0;
        pitch = u < 0.2 ? heelStrike * (1 - THREE.MathUtils.smoothstep(u, 0, 0.2))
          : toeOff * THREE.MathUtils.smoothstep(u, 0.55, 1);
      } else {
        const v = (p - stance) / (1 - stance);
        fz = stride * (THREE.MathUtils.smootherstep(v, 0, 1) - 0.5) * dir - skid * (1 - THREE.MathUtils.smoothstep(v, 0, 0.3));
        lift = Math.sin(Math.PI * Math.pow(v, 0.8)) * THREE.MathUtils.lerp(0.07, 0.2, run);
        pitch = THREE.MathUtils.lerp(toeOff, heelStrike, THREE.MathUtils.smoothstep(v, 0.1, 0.85));
      }
      // Ankle position so the heel (toe up) or the toe (heel up) stays the pivot on the ground.
      const [cy, cz] = pitch < 0 ? HEEL : TOE;
      const cos = Math.cos(pitch), sin = Math.sin(pitch);
      let ay = -(cy * cos - cz * sin) + lift, az = fz + cz - (cy * sin + cz * cos);
      // Blend with the idle stance and the tucked jump pose.
      const w = gaitW;
      ay = THREE.MathUtils.lerp(-HEEL[0], ay, w);
      az = THREE.MathUtils.lerp(0, az, w);
      pitch *= w;
      // Each boot stands on the terrain under it, not on the height at the character's centre.
      footV.set(side * 0.09, 0, az).applyMatrix4(scaled.matrixWorld);
      ay += (Math.max(surfaceHeight(footV.x, footV.z, root.position.y + 0.3), WATER_LEVEL - 0.6, floor ?? -Infinity) - root.position.y) / SCALE * (1 - air);
      ay = THREE.MathUtils.lerp(ay, 0.25, air);
      az = THREE.MathUtils.lerp(az, 0.06, air);
      pitch = THREE.MathUtils.lerp(pitch, 0.35, air);

      footV.set(side * 0.09, ay, az).applyMatrix4(bodyInvM);
      const dy = footV.y - hip.position.y, dz = footV.z - hip.position.z;
      const dist = THREE.MathUtils.clamp(Math.hypot(dy, dz), 0.1, LEG * 2 - 1e-4);
      const toward = Math.atan2(-dz, -dy);
      const open = Math.acos(dist / (2 * LEG));
      hip.rotation.x = toward - open;
      knee.rotation.x = Math.PI - Math.acos(1 - (dist * dist) / (2 * LEG * LEG));
      ankle.rotation.x = pitch - body.rotation.x - hip.rotation.x - knee.rotation.x;
    });

    // Arms hang relaxed, swing opposite the legs, and fly up when jumping.
    arms.forEach(({ shoulder, elbow, hand, side }) => {
      const idle = Math.sin(t * 1.6 + side) * 0.04 * (1 - gait);
      // Shoulders pulled back: arms hang loose and straight, a touch behind the belly.
      shoulder.rotation.x = -side * step * 0.55 * gait + 0.06;
      shoulder.rotation.z = side * (0.24 + idle + air * 1.5);
      elbow.rotation.x = -(0.12 + 0.45 * gait + Math.max(0, side * step) * 0.3 * gait) - air * 0.5;
      hand.rotation.x = -0.15;
      // Pushing: both arms straight out onto the tailgate. Pulling: arms back, fists on the drawbar.
      const free = 1 - holding;
      shoulder.rotation.x = shoulder.rotation.x * free - 1.5 * pushW + 0.5 * pullW - 1.2 * ropeW - 1.1 * crankW;
      shoulder.rotation.z = shoulder.rotation.z * free + side * (0.12 * pushW + 0.18 * pullW);
      elbow.rotation.x = elbow.rotation.x * free - (0.3 - 0.15 * strain) * pushW - 0.1 * pullW;
      hand.rotation.x = hand.rotation.x * free - 0.5 * pushW;
    });
    if (hands && holding > 0.01) reachFor(hands, Math.min(1, holding), pullW > pushW + ropeW);
    // Drinking: the carton is tipped up against the mouth (under the moustache) and the right hand holds
    // it there, so nothing goes through the face.
    // Torch: the right hand grips the stick a little above its foot.
    if (torchW > 0.001) solveArm(rightArm, rig.worldToLocal(torchSpot.localToWorld(ikHold.set(0, 0.18, 0))), torchW, false);
    if (drinkW > 0.001) solveArm(rightArm, rig.worldToLocal(mouth.localToWorld(ikHold.set(0, -0.12, 0.17))), drinkW, false);
    // Axe: right hand on the grip; the left hand joins lower on the handle to swing.
    axeSpot.updateMatrix();
    if (axeW > 0.001) solveArm(rightArm, ikHold.set(0, 0, 0).applyMatrix4(axeSpot.matrix), axeW, false);
    if (chopW > 0.001) solveArm(leftArm, ikHold.set(0, -0.16, 0).applyMatrix4(axeSpot.matrix), chopW * axeW, false);
    if (carryW > 0.001) arms.forEach((arm) => solveArm(arm, ikHold.set(arm.side * 0.27, 0.47, 0.36), carryW, false));
    waveT = Math.max(0, waveT - dt);
    // Eases up, holds while the hand waves, and comes down in the last half second.
    waveW = THREE.MathUtils.damp(waveW, waveT > 0.45 ? 1 : 0, 7, dt);
    if (waveW > 0.001) {
      // Side to side about three times a second, the swing building up as the arm rises.
      const swing = Math.sin((WAVE_TIME - waveT) * Math.PI * 2 * 1.6) * waveW;
      solveArm(rightArm, ikHold.set(-0.46 + 0.1 * swing, 1.18 - 0.02 * Math.abs(swing), 0.14), waveW, false);
      // The open palm turned to whoever is being greeted.
      rightArm.hand.rotation.x = THREE.MathUtils.lerp(rightArm.hand.rotation.x, 0.3, waveW);
    }
    hat.rotation.z = 0.1 - body.rotation.z * 0.4;
    // Pushing: the hat is shoved back on the head so the brim clears the tailgate.
    // With hair under it the hat is tipped back less (the brim would sink into the hair at the back).
    hat.rotation.x = 0.03 - (hasHair ? 0.25 : 0.6) * pushW;
    hat.position.y = hatBase + Math.max(0, -squashVel) * 0.01;

    // Cheering: the right arm reaches up and swings the hat round in little circles over the head,
    // the hat spinning on itself; it goes back on the head at the end.
    cheerT = Math.max(0, cheerT - dt);
    cheerW = THREE.MathUtils.damp(cheerW, cheerT > 0.35 ? 1 : 0, 7, dt);
    if (cheerW > 0.001) {
      const right = rightArm;
      const a = t * 10;
      solveArm(right, ikHold.set(-0.2 + Math.cos(a) * 0.09, 1.4, 0.05 + Math.sin(a) * 0.09), cheerW, false);
      right.hand.updateWorldMatrix(true, false);
      rig.worldToLocal(right.hand.getWorldPosition(hatHand));
      hatSpin += dt * 14 * cheerW;
      hat.position.lerpVectors(hatRest, hatHand.add(ikHold.set(0, 0.1, 0)), cheerW);
      hat.rotation.set(hat.rotation.x * (1 - cheerW) + Math.sin(a) * 0.25 * cheerW, hatSpin * cheerW, hat.rotation.z * (1 - cheerW) + Math.cos(a) * 0.25 * cheerW);
    } else hatSpin = 0;

    // Expressions: the odd happy squint at rest, moustache perks up with joy and flaps in the air.
    happyTimer -= dt;
    if (happyTimer < 0) happyTimer = 6 + rng() * 6;
    const happy = (!moving && grounded && happyTimer < 1.4) || cheerT > 0 || waveT > 0 ? 1 : 0;
    joy = THREE.MathUtils.damp(joy, happy, 6, dt);
    moustache.position.y = moustacheRest.y + joy * 0.012 + Math.sin(t * 0.9) * 0.003 + Math.abs(Math.cos(walk)) * 0.006 * gait;
    moustache.scale.set(1 + joy * 0.06 + strain * 0.08, 1 - air * 0.12 + Math.sin(walk * 2) * 0.03 * gait - strain * 0.06, 1);
    // Brows shoot up in the air and with joy, and wiggle now and then.
    const wiggle = Math.max(0, Math.sin(t * 0.8)) ** 12;
    brows.forEach(({ mesh, side, rest }) => {
      mesh.position.y = rest.y + air * 0.035 + joy * 0.02 + wiggle * 0.015;
      // Effort knits the brows: inner ends pulled down.
      mesh.position.y -= strain * 0.012;
      mesh.rotation.z = -side * (0.12 + air * 0.15 - joy * 0.1 - strain * 0.4);
    });
    eyeWide = THREE.MathUtils.damp(eyeWide, grounded ? 1 : 1.12, 12, dt);

    lookTimer -= dt;
    if (lookTimer < 0) {
      lookTimer = 0.8 + rng() * 2.5;
      lookTarget.set((rng() - 0.5) * 0.03, (rng() - 0.5) * 0.02);
      if (moving) lookTarget.set(0, -0.004);
    }
    look.x = THREE.MathUtils.damp(look.x, lookTarget.x, 8, dt);
    look.y = THREE.MathUtils.damp(look.y, lookTarget.y, 8, dt);
    // Happy moments and running squash the eyes a touch instead of closing lids.
    const squint = 1 - joy * 0.18 - (sprint && moving ? 0.1 : 0) - strain * 0.3 - drinkW * 0.45;
    eyes.forEach(({ eye, pupil }) => {
      eye.scale.set(eyeWide, eyeWide * squint, 1);
      // Seeing stars after a tumble: pupils roll around.
      const d = Math.min(1, dizzy);
      pupil.position.x = look.x * (1 - d) + Math.cos(t * 11) * 0.014 * d;
      pupil.position.y = look.y * (1 - d) + Math.sin(t * 11) * 0.014 * d;
    });
  }

  // Fur on body, legs and arms (not on boots, eyes or hat).
  root.updateMatrixWorld(true);
  const bodyInv = rig.matrixWorld.clone().invert();
  const furred = [torso];
  body.traverse((o) => { if (o.isMesh && o.material === purple && o !== torso) furred.push(o); });
  const bodyFur = [];
  let torsoFur = null;
  for (const m of furred) {
    const toBody = bodyInv.clone().multiply(m.matrixWorld);
    const cut = thighs.includes(m) ? [SHORTS_HEM, 1] : [1, 0];
    const fur = addFur(m, m === torso ? { length: 0.075, density: 80, spots: false, toBody, cut, tank: shoulderPoint() } : { length: 0.022, density: 150, spots: false, toBody, cut });
    fur.material.uniforms.uRoot = { value: new THREE.Color(colors.root) };
    fur.material.uniforms.uTip = { value: new THREE.Color(colors.tip) };
    bodyFur.push(fur.material);
    if (m === torso) torsoFur = fur.material;
  }
  for (const [m, length] of [[moustache, 0.035], ...brows.map((b) => [b.mesh, 0.028])]) {
    const fur = addFur(m, { length, density: 140, spots: false, toBody: bodyInv.clone().multiply(m.matrixWorld) });
    fur.material.uniforms.uRoot = { value: new THREE.Color('#2e1a10') };
    fur.material.uniforms.uTip = { value: new THREE.Color('#9a6a44') };
  }
  root.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
  return {
    root, update, height: 1.93 * SCALE,
    // For a farmer who leaves the game: frees what was made for them alone (once off the scene).
    dispose() {
      dust.dispose();
      breath.dispose();
      root.traverse((o) => {
        const i = furMeshes.indexOf(o);
        if (i >= 0) furMeshes.splice(i, 1);
        o.geometry?.dispose();
        for (const m of [o.material ?? []].flat()) {
          if (m.map && !isShared(m.map)) m.map.dispose();
          m.dispose();
        }
      });
    },
    // Dress as another skin: fur colours, face and outfit (top, shorts, hat, boots, pack; see SKINS).
    // body: 'm' (the farmer's figure) or 'f'; outfit.bottom is 'shorts' (in outfit.shorts cloth), a
    // skirt or trousers; outfit.scarf: a scarf colour.
    setSkin({ colors: look, outfit, face, body = 'm' }) {
      moustache.visible = face?.moustache ?? true;
      for (const e of eyes) e.lashes.visible = !!face?.lashes;
      const wear = { top: 'tank', bottom: 'shorts', shorts: 'denim', hat: 'straw', boots: 'rubber', pack: 'packCanvas', ...outfit };
      const names = ['torso', wear.top, wear.bottom, wear.hat, wear.boots, wear.pack, ...(wear.scarf ? ['scarf'] : []), ...(wear.hair ? ['hairCap', wear.hair] : [])];
      for (const name of names) piece(name, body);
      const worn = names.map((n) => pieceKey(n, body));
      hasHair = !!wear.hair;
      for (const [key, parts] of Object.entries(pieces)) for (const m of parts) m.visible = worn.includes(key);
      if (wear.scarf) pieces[pieceKey('scarf', body)].cloth.map = bandanaTexture(wear.scarf);
      if (body !== 'm') {
        const u = pieces[pieceKey('torso', body)].fur.uniforms;
        u.uScarf.value = wear.scarf ? 1 : 0;
        u.uHair.value = wear.hair ? 1 : 0;
      }
      purple.color.set(look.skin);
      for (const m of bodyFur) { m.uniforms.uRoot.value.set(look.root); m.uniforms.uTip.value.set(look.tip); }
      strawHat.userData.ribbon.color.set(look.ribbon);
      if (wear.hatColor && pieces.cowboyHat) {
        pieces.cowboyHat.hat.userData.felt.color.set(wear.hatColor);
        pieces.cowboyHat.hat.userData.edge.color.set(wear.hatColor).multiplyScalar(0.7);
      }
      shortsCloth.canvas ??= [canvasTexture('#6b4527'), canvasTexture('#86603c')];
      [denimMat.map, denimLight.map] = shortsCloth[wear.shorts];
      // Fur hidden under a shirt (2) or the tank top (1).
      const fur = body === 'm' ? torsoFur : pieces[pieceKey('torso', body)].fur;
      fur.uniforms.uTank.value = wear.top === 'tank' ? 1 : 2;
      // Outfit pieces are built when first worn: their small parts (rivets, stitches) cast no shadow.
      dropSmallShadows(root, 0.05);
    },
    // Things worn on the body (in the unscaled body space, so they sway with it).
    attach: (obj) => rig.add(obj),
    // Something held in the right hand (unscaled body units).
    // Something held up to the mouth (unscaled body units, origin just in front of the lips).
    hold: (obj) => mouth.add(obj),
    // Where a torch is held: right hand side, leaning out so the flame clears the hat brim.
    torchSpot,
    axeSpot,
    plankSpot,
    flip: () => { flipT = 0; flipDir = 1; },
    cheer: (seconds = 3.6) => { cheerT = seconds; },
    // A friendly wave of the right hand; ignored while one is under way.
    wave: () => { if (waveT <= 0) waveT = WAVE_TIME; },
    get waving() { return waveT > 0; },
    stopWave: () => { waveT = 0; },
    tumble: () => { flipT = 0; flipDir = -1; dizzy = 2.2; },
  };
}

// Textures every farmer shares: made once, and left alone when one farmer is disposed of.
const sharedTextures = new Map();
function sharedTexture(key, make) {
  if (!sharedTextures.has(key)) sharedTextures.set(key, make());
  return sharedTextures.get(key);
}
const isShared = (tex) => [...sharedTextures.values()].includes(tex);

function dustTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(236, 222, 190, 0.9)');
  grad.addColorStop(1, 'rgba(236, 222, 190, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Soft dust puffs kicked up by the boots; a small pool of sprites living in world space.
function createDust() {
  const tex = sharedTexture('dust', dustTexture);
  const group = new THREE.Group();
  const pool = Array.from({ length: 18 }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
    sprite.visible = false;
    group.add(sprite);
    return { sprite, age: 1, vel: new THREE.Vector3(), size: 0.1 };
  });
  let next = 0;
  const at = new THREE.Vector3();
  return {
    dispose() { group.removeFromParent(); for (const d of pool) d.sprite.material.dispose(); },
    puff(ankle, strength) {
      ankle.getWorldPosition(at);
      at.y -= 0.09;
      for (let i = 0; i < 3; i++) {
        const d = pool[next++ % pool.length];
        const a = rng() * Math.PI * 2;
        d.sprite.position.copy(at);
        d.vel.set(Math.cos(a) * 0.35, 0.18 + rng() * 0.15, Math.sin(a) * 0.35).multiplyScalar(strength);
        d.size = (0.07 + rng() * 0.05) * strength;
        d.age = 0;
        d.sprite.visible = true;
      }
    },
    update(dt, scene) {
      if (scene && group.parent !== scene) scene.add(group);
      for (const d of pool) {
        if (d.age >= 1) continue;
        d.age = Math.min(1, d.age + dt / 0.6);
        d.vel.multiplyScalar(Math.exp(-4 * dt));
        d.sprite.position.addScaledVector(d.vel, dt);
        d.sprite.scale.setScalar(d.size * (1 + d.age * 2.2));
        d.sprite.material.opacity = 0.55 * (1 - d.age) ** 1.5;
        d.sprite.visible = d.age < 1;
      }
    },
  };
}

// How cold the air is (0..1): breath shows as a faint wisp in the warm and a white cloud in the cold.
let chill = 0;
export function setChill(k) { chill = k; }

function breathTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.8)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

function createBreath() {
  const tex = sharedTexture('breath', breathTexture);
  const group = new THREE.Group();
  const pool = Array.from({ length: 4 }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
    sprite.visible = false;
    group.add(sprite);
    return { sprite, age: 1, vel: new THREE.Vector3() };
  });
  let next = 0;
  return {
    dispose() { group.removeFromParent(); for (const d of pool) d.sprite.material.dispose(); },
    puff(mouth, dir) {
      const d = pool[next++ % pool.length];
      mouth.getWorldPosition(d.sprite.position);
      d.vel.copy(dir).multiplyScalar(0.35);
      d.age = 0;
    },
    update(dt, scene) {
      if (scene && group.parent !== scene) scene.add(group);
      for (const d of pool) {
        if (d.age >= 1) continue;
        d.age = Math.min(1, d.age + dt / 0.9);
        d.vel.multiplyScalar(Math.exp(-2.5 * dt));
        d.sprite.position.addScaledVector(d.vel, dt);
        d.sprite.scale.setScalar(0.05 + d.age * 0.16);
        d.sprite.material.opacity = (0.08 + 0.42 * chill) * Math.sin(Math.PI * Math.sqrt(d.age));
        d.sprite.visible = d.age < 1;
      }
    },
  };
}

// Sulley-style fur rendered as stacked shells: each shell is the mesh pushed out along its
// normals and only keeps the fragments where a strand reaches that height.
// Thirty shells are thirty times the body's triangles: fewer are drawn from afar and on slow machines.
const FUR_LAYERS = 30;
const furMeshes = [];
const furAt = new THREE.Vector3();
// maxLayers: the quality's cap, for fur right by the camera; a third of it is left past 22 m.
// crowd: how many farmers are in the game. They all stand round the wagon, right by the camera, so
// distance spares nothing: past three, the layers are shared out between them instead.
export function updateFurDetail(cameraPos, maxLayers = FUR_LAYERS, crowd = 1) {
  const share = Math.min(1, 3 / crowd);
  for (const fur of furMeshes) {
    const near = 1 - THREE.MathUtils.smoothstep(furAt.setFromMatrixPosition(fur.matrixWorld).distanceTo(cameraPos), 5, 22);
    const layers = Math.max(4, Math.round(Math.min(maxLayers, FUR_LAYERS) * (0.33 + 0.67 * near) * share));
    fur.geometry.instanceCount = layers;
    fur.material.uniforms.uLayers.value = layers;
  }
}
const furUniforms = {
  uSun: { value: new THREE.Vector3(-0.47, 0.83, -0.3).normalize() },
  uSunColor: { value: new THREE.Color('#ffe4b8').multiplyScalar(1.6) },
  uSky: { value: new THREE.Color('#d8e8ff').multiplyScalar(0.75) },
  uGround: { value: new THREE.Color('#5a6b30').multiplyScalar(0.6) },
  uRoot: { value: new THREE.Color('#5b33a0') },
  uTip: { value: new THREE.Color('#b48cf2') },
  uSpot: { value: new THREE.Color('#3d1f74') },
  // Spheres (in the body's space) kept fur-free: the eyes.
  uTorchPos: { value: new THREE.Vector3(0, -1000, 0) },
  uTorchLight: { value: new THREE.Color(0, 0, 0) },
  uMask: { value: [new THREE.Vector4(-0.108, 0.655, 0.25, 0.06), new THREE.Vector4(0.108, 0.655, 0.25, 0.06), new THREE.Vector4(0, 0.445, 0.3, 0.075)] },
};

// Day/night: the fur shader lights itself, so it follows the scene's key light and ambient here.
export function setFurLight(dir, color, sky, ground) {
  furUniforms.uSun.value.copy(dir);
  furUniforms.uSunColor.value.copy(color);
  furUniforms.uSky.value.copy(sky);
  furUniforms.uGround.value.copy(ground);
}

// Torchlight for the fur: position and colour (times intensity) of the nearest burning torch.
export function setFurTorch(pos, light) {
  furUniforms.uTorchPos.value.copy(pos);
  furUniforms.uTorchLight.value.copy(light);
}

export function addFur(mesh, { length = 0.035, density = 90, spots = true, toBody = new THREE.Matrix4(), cut = [1, 0], tank = null } = {}) {
  const src = mesh.geometry;
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = src.index;
  geo.setAttribute('position', src.attributes.position);
  geo.setAttribute('normal', src.attributes.normal);
  geo.instanceCount = FUR_LAYERS;
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uLength: { value: length },
      uLayers: { value: FUR_LAYERS },
      uDensity: { value: density },
      uSpots: { value: spots ? 1 : 0 },
      uToBody: { value: toBody },
      uCut: { value: new THREE.Vector2(...cut) },
      uTank: { value: tank ? 1 : 0 },
      uScarf: { value: 0 },
      uHair: { value: 0 },
      uShoulder: { value: new THREE.Vector3(...(tank || [0, 0, 0])) },
    }]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      uniform float uLength;
      uniform mat4 uToBody;
      uniform float uLayers;
      varying float vH;
      varying vec3 vObj;
      varying vec3 vBody;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vH = (float(gl_InstanceID) + 1.0) / uLayers;
        vec3 p = position + normal * vH * uLength;
        // Strands droop a little under their own weight.
        p.y -= vH * vH * uLength * 0.6;
        vObj = position;
        vBody = (uToBody * vec4(position, 1.0)).xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vWorldPos = (modelMatrix * vec4(p, 1.0)).xyz;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uDensity, uSpots;
      uniform vec2 uCut;
      uniform float uTank, uScarf, uHair;
      uniform vec3 uShoulder;
      uniform vec3 uSun, uSunColor, uSky, uGround, uRoot, uTip, uSpot;
      uniform vec4 uMask[3];
      uniform vec3 uTorchPos, uTorchLight;
      varying float vH;
      varying vec3 vObj;
      varying vec3 vBody;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      ${BEND_GLSL}
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float vnoise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      void main() {
        // No fur under the clothes (a height band in the body's rest pose).
        if (vBody.y > uCut.x && vBody.y < uCut.y) discard;
        // Under the scalp hair (a little inside its outline, so no bare skin shows at its edges).
        if (uHair > 0.5) {
          float hz = vBody.z - bendAt(vBody.y);
          if (vBody.y > ${(HAIR.nape + 0.025).toFixed(3)} && hz < ${(HAIR.front - 0.025).toFixed(3)} + max(0.0, vBody.y - ${HAIR.line.toFixed(3)}) * 3.0) discard;
        }
        // Under the scarf: its band round the neck and the triangle in front.
        if (uScarf > 0.5) {
          float sa = atan(vBody.x, vBody.z - bendAt(vBody.y));
          float edge = ${SCARF.top.toFixed(3)} + ${SCARF.lift.toFixed(3)} * exp(-pow(sa / ${SCARF.liftW.toFixed(3)}, 2.0));
          if (vBody.y < edge && vBody.y > edge - 0.04) discard;
          float tri = (edge - vBody.y) / (edge - ${SCARF.point.toFixed(3)});
          if (tri > 0.0 && tri < 1.0 && abs(sa) < ${SCARF.half.toFixed(3)} * (1.0 - tri) * 0.92) discard;
        }
        // Under the top and shorts (same outline as their geometry): the tank top (1), except in the
        // armholes, or a shirt (2).
        if (uTank > 0.5) {
          float a = atan(vBody.x, vBody.z - bendAt(vBody.y));
          float top = uTank > 1.5
            ? ${SHIRT.back.toFixed(3)} - ${SHIRT.dip.toFixed(3)} * exp(-pow(a / ${SHIRT.width.toFixed(3)}, 2.0))
            : ${TANK.back.toFixed(3)} - ${(TANK.back - TANK.front).toFixed(3)} * exp(-pow(a / ${TANK.neckW.toFixed(3)}, 2.0))
              + ${TANK.strap.toFixed(3)} * exp(-pow((abs(a) - 1.5708) / 0.42, 2.0));
          bool armhole = uTank < 1.5 && distance(vec3(abs(vBody.x), vBody.yz), uShoulder) < ${TANK.armR.toFixed(3)};
          if (vBody.y < top && !armhole) discard;
        }
        // Fur gets shorter towards the eyes instead of stopping in a hard bald ring.
        float m = 1.0;
        for (int i = 0; i < 3; i++) m = min(m, smoothstep(uMask[i].w, uMask[i].w + 0.05, distance(vBody, uMask[i].xyz)));
        // Clumped strands: coarse clumps modulate fine strand cells.
        float strand = vnoise(vObj * uDensity);
        float clump = vnoise(vObj * uDensity * 0.18 + 7.0);
        float reach = (strand * 0.75 + clump * 0.35) * m;
        if (reach < vH) discard;
        vec3 col = mix(uRoot, uTip, vH);
        if (uSpots > 0.5) {
          float s = smoothstep(0.58, 0.68, vnoise(vBody * 7.0 + 3.0) * 0.8 + vnoise(vBody * 15.0) * 0.2);
          col = mix(col, uSpot * mix(0.8, 1.4, vH), s);
        }
        vec3 n = normalize(vWorldNormal);
        float sun = max(dot(n, uSun), 0.0) * 0.8 + 0.2;
        vec3 light = uSunColor * sun * mix(0.35, 1.0, vH) + mix(uGround, uSky, n.y * 0.5 + 0.5);
        // Nearest torch: warm light falling off with distance, brighter on the side facing it.
        vec3 toTorch = uTorchPos - vWorldPos;
        float td = length(toTorch);
        float fall = (1.0 - smoothstep(4.0, 13.0, td)) / (1.0 + td * td * 0.08);
        light += uTorchLight * fall * (0.35 + 0.65 * max(dot(n, toTorch / max(td, 1e-3)), 0.0)) * mix(0.5, 1.0, vH);
        gl_FragColor = vec4(col * light, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  Object.assign(mat.uniforms, furUniforms);
  const fur = new THREE.Mesh(geo, mat);
  fur.frustumCulled = false;
  mesh.add(fur);
  furMeshes.push(fur);
  return fur;
}
