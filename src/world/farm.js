import * as THREE from 'three';
import { mulberry32 } from './geography.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const rng = mulberry32(2024);

function canvasTexture(size, draw, repeat = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}

const STRAW = ['#e2c46e', '#d4b257', '#ecd48a', '#c9a24a', '#f0dc9c', '#b8913f'];

// Side of the bale: straw laid around the circumference plus a few twine bands.
function strawSideTexture() {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#d8b862';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      g.strokeStyle = STRAW[Math.floor(rng() * STRAW.length)];
      g.globalAlpha = 0.5 + rng() * 0.5;
      g.lineWidth = 0.8 + rng() * 1.4;
      const x = rng() * s, y = rng() * s, len = 10 + rng() * 26, a = (rng() - 0.5) * 0.5;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }
    g.globalAlpha = 1;
    for (const v of [0.22, 0.5, 0.78]) {
      g.fillStyle = 'rgba(120, 90, 40, 0.3)';
      g.fillRect(0, v * s - 2, s, 4);
      g.fillStyle = 'rgba(236, 226, 196, 0.6)';
      g.fillRect(0, v * s - 0.75, s, 1.5);
    }
  }, [3, 1]);
}

// End face: straw rolled into a spiral.
function strawEndTexture() {
  return canvasTexture(256, (g, s) => {
    const c = s / 2;
    g.fillStyle = '#c9a550';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1800; i++) {
      const t = rng() * 26;
      const r = (t / 26) * c * 0.98;
      const a = t * Math.PI * 2 * 0.98 + rng() * 0.4;
      g.strokeStyle = STRAW[Math.floor(rng() * STRAW.length)];
      g.globalAlpha = 0.6 + rng() * 0.4;
      g.lineWidth = 0.8 + rng() * 1.6;
      const len = 0.15 + rng() * 0.35;
      g.beginPath();
      g.arc(c, c, r, a, a + len);
      g.stroke();
    }
    g.globalAlpha = 1;
    // Darker gaps between spiral layers give depth.
    g.strokeStyle = 'rgba(110, 80, 30, 0.35)';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let t = 0; t < 26; t += 0.02) {
      const r = (t / 26) * c * 0.98, a = t * Math.PI * 2;
      const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
      t ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    const shade = g.createRadialGradient(c, c, 0, c, c, c);
    shade.addColorStop(0, 'rgba(90, 60, 20, 0.35)');
    shade.addColorStop(0.5, 'rgba(90, 60, 20, 0)');
    shade.addColorStop(1, 'rgba(255, 240, 200, 0.12)');
    g.fillStyle = shade;
    g.fillRect(0, 0, s, s);
  });
}

function woodTexture() {
  return canvasTexture(64, (g, s) => {
    g.fillStyle = '#9a7048';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(${rng() < 0.5 ? '60,40,20' : '200,170,130'},0.25)`;
      g.fillRect(rng() * s, 0, 1 + rng(), s);
    }
  }, [1, 4]);
}

let materials = null;
function getMaterials() {
  if (materials) return materials;
  const side = strawSideTexture(), end = strawEndTexture();
  materials = {
    side: new THREE.MeshStandardMaterial({ map: side, bumpMap: side, bumpScale: 2.5, roughness: 1 }),
    end: new THREE.MeshStandardMaterial({ map: end, bumpMap: end, bumpScale: 3, roughness: 1 }),
    straw: new THREE.MeshStandardMaterial({ color: '#e0c26c', roughness: 1 }),
    wood: new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.8 }),
    steel: new THREE.MeshStandardMaterial({ color: '#8e979c', metalness: 0.85, roughness: 0.35 }),
    zinc: new THREE.MeshStandardMaterial({ color: '#b4bcc0', metalness: 0.75, roughness: 0.45, side: THREE.DoubleSide }),
    water: new THREE.MeshStandardMaterial({ color: '#3d6f7a', metalness: 0.2, roughness: 0.08 }),
  };
  return materials;
}

const cast = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

export function createRoundBale(radius = 0.62, length = 1.15) {
  const m = getMaterials();
  const bale = new THREE.Group();
  const h = length / 2, b = 0.09;
  // Rounded rim: the profile bulges slightly in the middle, like a real compressed bale.
  const profile = [];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * Math.PI / 2;
    profile.push(new THREE.Vector2(radius - b + Math.sin(a) * b, -h + b - Math.cos(a) * b));
  }
  profile.push(new THREE.Vector2(radius + 0.02, 0));
  for (let i = 6; i >= 0; i--) {
    const a = (i / 6) * Math.PI / 2;
    profile.push(new THREE.Vector2(radius - b + Math.sin(a) * b, h - b + Math.cos(a) * b));
  }
  bale.add(cast(new THREE.Mesh(new THREE.LatheGeometry(profile, 40), m.side)));
  for (const sgn of [-1, 1]) {
    const cap = cast(new THREE.Mesh(new THREE.CircleGeometry(radius - b + 0.005, 40), m.end));
    cap.rotation.x = sgn * -Math.PI / 2;
    cap.rotation.z = rng() * Math.PI * 2;
    cap.position.y = sgn * (h - 0.003);
    bale.add(cap);
  }
  // A few stray straws sticking out of the surface.
  const strand = new THREE.CylinderGeometry(0.004, 0.004, 0.18, 3);
  for (let i = 0; i < 26; i++) {
    const s = new THREE.Mesh(strand, m.straw);
    const a = rng() * Math.PI * 2, y = (rng() - 0.5) * length * 0.95;
    s.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
    s.lookAt(Math.cos(a) * radius * 2, y + (rng() - 0.5) * 0.4, Math.sin(a) * radius * 2);
    s.rotateX(Math.PI / 2);
    bale.add(s);
  }
  return bale;
}

export function createPitchfork() {
  const m = getMaterials();
  const fork = new THREE.Group();
  const handle = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, 1.35, 8), m.wood));
  handle.position.y = 0.675;
  fork.add(handle);
  const ferrule = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.12, 8), m.steel));
  ferrule.position.y = 1.38;
  fork.add(ferrule);
  const bar = cast(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.025, 0.02), m.steel));
  bar.position.y = 1.45;
  fork.add(bar);
  // Four slightly curved tines.
  for (let i = 0; i < 4; i++) {
    const x = -0.09 + i * 0.06;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(x, 1.45, 0), new THREE.Vector3(x, 1.62, 0.02), new THREE.Vector3(x * 1.05, 1.76, 0.07)
    );
    fork.add(cast(new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.0065, 5), m.steel)));
  }
  return fork;
}

export function createBucket() {
  const m = getMaterials();
  const bucket = new THREE.Group();
  const body = cast(new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0, 0.0), new THREE.Vector2(0.135, 0.0), new THREE.Vector2(0.14, 0.01),
    new THREE.Vector2(0.155, 0.12), new THREE.Vector2(0.158, 0.125), new THREE.Vector2(0.17, 0.24),
    new THREE.Vector2(0.172, 0.245), new THREE.Vector2(0.185, 0.32),
  ], 28), m.zinc));
  bucket.add(body);
  const rim = cast(new THREE.Mesh(new THREE.TorusGeometry(0.186, 0.008, 6, 32), m.zinc));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.32;
  bucket.add(rim);
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.172, 28), m.water);
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.25;
  bucket.add(water);
  for (const s of [-1, 1]) {
    const ear = cast(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.03), m.steel));
    ear.position.set(s * 0.185, 0.3, 0);
    bucket.add(ear);
  }
  // Handle resting tilted down on one side.
  const handle = cast(new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.005, 5, 24, Math.PI), m.steel));
  handle.position.y = 0.3;
  handle.rotation.x = -1.15;
  bucket.add(handle);
  return bucket;
}

// Loose straw scattered on the ground around (0, 0).
export function createStrawLitter(count, radius, groundAt) {
  const m = getMaterials();
  const geo = new THREE.BoxGeometry(0.008, 0.004, 0.16);
  const mesh = new THREE.InstancedMesh(geo, m.straw, count);
  const mat4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * radius;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    p.set(x, groundAt(x, z) + 0.01, z);
    e.set((rng() - 0.5) * 0.3, rng() * Math.PI * 2, (rng() - 0.5) * 0.3);
    s.set(1, 1, 0.6 + rng() * 0.8);
    mesh.setMatrixAt(i, mat4.compose(p, q.setFromEuler(e), s));
  }
  mesh.receiveShadow = true;
  return mesh;
}

function plankTexture(base) {
  return canvasTexture(128, (g, s) => {
    g.fillStyle = base;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(${rng() < 0.5 ? '50,32,18' : '210,180,140'},${0.12 + rng() * 0.15})`;
      g.lineWidth = 0.6 + rng();
      const y = rng() * s;
      g.beginPath();
      g.moveTo(0, y);
      g.bezierCurveTo(s * 0.3, y + (rng() - 0.5) * 6, s * 0.6, y + (rng() - 0.5) * 6, s, y + (rng() - 0.5) * 4);
      g.stroke();
    }
    // A couple of knots.
    for (let k = 0; k < 2; k++) {
      g.fillStyle = 'rgba(60,38,20,0.5)';
      g.beginPath();
      g.ellipse(rng() * s, rng() * s, 3 + rng() * 3, 1.5 + rng() * 1.5, 0, 0, Math.PI * 2);
      g.fill();
    }
  });
}

function burlapTexture() {
  return canvasTexture(64, (g, s) => {
    g.fillStyle = '#b39a6e';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < s; i += 2) {
      g.fillStyle = 'rgba(80,60,30,0.18)';
      g.fillRect(i, 0, 1, s);
      g.fillRect(0, i, s, 1);
    }
  }, [2, 2]);
}

// Bakes every mesh of a group into one mesh per material (far fewer draw calls).
function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.clone() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    const list = buckets.get(o.material) ?? [];
    list.push(g.index ? g.toNonIndexed() : g);
    buckets.set(o.material, list);
  });
  const out = new THREE.Group();
  for (const [mat, list] of buckets) out.add(cast(new THREE.Mesh(mergeGeometries(list), mat)));
  return out;
}

// Faded barn-red paint over the plank grain, chipped along the edges and here and there in the middle.
function paintTexture() {
  return canvasTexture(128, (g, s) => {
    g.fillStyle = '#8a6a48';
    g.fillRect(0, 0, s, s);
    g.fillStyle = '#9b3b2a';
    g.fillRect(0, 0, s, s);
    // Brush strokes along the grain, lighter where the sun bleached it.
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(${rng() < 0.5 ? '70,20,12' : '205,120,95'},${0.08 + rng() * 0.12})`;
      g.fillRect(0, rng() * s, s, 1 + rng() * 3);
    }
    // Chips: bare wood showing through, mostly along the top and bottom edges.
    for (let i = 0; i < 46; i++) {
      const edge = rng() < 0.7;
      const y = edge ? (rng() < 0.5 ? rng() * 10 : s - rng() * 10) : rng() * s;
      g.fillStyle = rng() < 0.6 ? '#8a6a48' : '#6e5136';
      g.beginPath();
      g.ellipse(rng() * s, y, 2 + rng() * 7, 1 + rng() * 2.5, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
      g.fill();
    }
    // Grime settling into the grain.
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `rgba(40,20,10,${0.08 + rng() * 0.1})`;
      g.lineWidth = 0.6;
      const y = rng() * s;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(s, y + (rng() - 0.5) * 4);
      g.stroke();
    }
  });
}

// Hay wagon: plank bed on a frame, painted ladder sides, spoked iron-tyred wheels, drawbar and a lashed load.
export function createCart() {
  const m = getMaterials();
  // A few tints so the planks do not all look cut from the same board.
  const planks = ['#93704c', '#8a6744', '#9c7a54'].map((c) => new THREE.MeshStandardMaterial({ map: plankTexture(c), roughness: 0.9 }));
  const plank = planks[0];
  const frameWood = new THREE.MeshStandardMaterial({ map: plankTexture('#6e4f33'), roughness: 0.9 });
  const paint = new THREE.MeshStandardMaterial({ map: paintTexture(), roughness: 0.8 });
  const iron = new THREE.MeshStandardMaterial({ color: '#3b3836', metalness: 0.7, roughness: 0.55 });
  const rimSteel = new THREE.MeshStandardMaterial({ color: '#a7a39c', metalness: 0.8, roughness: 0.4 });
  const burlap = new THREE.MeshStandardMaterial({ map: burlapTexture(), roughness: 1 });
  const cord = new THREE.MeshStandardMaterial({ color: '#c4a065', roughness: 0.95 });
  const parts = new THREE.Group();
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    parts.add(mesh);
    return mesh;
  };
  // Woodwork with softened edges: sharp boxes read as plastic.
  const board = (w, h, d) => new RoundedBoxGeometry(w, h, d, 2, Math.min(0.012, Math.min(w, h, d) * 0.3));
  const rivetGeo = new THREE.CylinderGeometry(0.011, 0.013, 0.012, 8);
  // A rivet head on a face whose outward normal is +x (side = 1) or -x, or +z / -z (alongZ).
  const rivet = (x, y, z, side, alongZ = false) => add(rivetGeo, iron, x, y, z, alongZ ? side * Math.PI / 2 : 0, 0, alongZ ? 0 : -side * Math.PI / 2);

  const L = 2.7, W = 1.35, bedY = 0.78;
  const frontAxleZ = 0.95, rearAxleZ = -0.9, rFront = 0.4, rRear = 0.5;

  // Frame: two long sills and cross members.
  for (const s of [-1, 1]) add(board(0.09, 0.11, L + 0.1), frameWood, s * (W / 2 - 0.12), bedY - 0.08, 0);
  for (const z of [-L / 2 + 0.05, -0.45, 0.45, L / 2 - 0.05]) add(board(W - 0.1, 0.08, 0.08), frameWood, 0, bedY - 0.1, z);

  // Floor planks with small gaps, each a little different.
  const n = 6, pw = (W - 0.04) / n;
  for (let i = 0; i < n; i++) add(board(pw - 0.012, 0.045, L), planks[Math.floor(rng() * planks.length)], -W / 2 + 0.02 + pw * (i + 0.5), bedY + (rng() - 0.5) * 0.006, 0);

  // Ladder sides: posts, a top rail, a middle rail and a painted lower board, riveted where they cross.
  const postZ = (i) => -L / 2 + 0.05 + (i * (L - 0.1)) / 6;
  for (const s of [-1, 1]) {
    const x = s * (W / 2 - 0.02);
    for (let i = 0; i <= 6; i++) {
      add(board(0.05, 0.62, 0.05), frameWood, x, bedY + 0.31, postZ(i));
      for (const y of [bedY + 0.08, bedY + 0.2, bedY + 0.4]) rivet(x + s * 0.028, y, postZ(i), s);
    }
    add(board(0.07, 0.06, L + 0.12), frameWood, x, bedY + 0.62, 0);
    add(board(0.035, 0.2, L), paint, x, bedY + 0.14, 0);
    add(board(0.035, 0.035, L), frameWood, x, bedY + 0.4, 0);
    // Iron corner brackets, bolted through.
    for (const z of [-L / 2 + 0.05, L / 2 - 0.05]) {
      add(board(0.06, 0.18, 0.08), iron, x + s * 0.02, bedY + 0.08, z);
      for (const y of [bedY + 0.03, bedY + 0.13]) rivet(x + s * 0.052, y, z, s);
    }
    // Stake pockets holding the posts to the sills.
    for (let i = 1; i < 6; i += 2) add(board(0.03, 0.1, 0.08), iron, x + s * 0.03, bedY - 0.06, postZ(i));
  }
  // Front board and tailgate: painted, with iron straps.
  for (const z of [L / 2 - 0.02, -L / 2 + 0.02]) {
    const out = Math.sign(z);
    add(board(W - 0.04, 0.22, 0.035), paint, 0, bedY + 0.14, z);
    add(board(W - 0.04, 0.2, 0.035), paint, 0, bedY + 0.38, z);
    for (const s of [-1, 1]) {
      add(board(0.03, 0.5, 0.05), iron, s * 0.35, bedY + 0.26, z);
      for (const y of [bedY + 0.08, bedY + 0.26, bedY + 0.44]) rivet(s * 0.35, y, z + out * 0.028, out, true);
    }
  }

  // Wheels with hub, spokes, felloe and iron tyre. Each wheel is its own mesh group so it can spin
  // around its local z axis; the mount turns that axis sideways.
  const wheels = [];
  const wheel = (r, x, z, parent) => {
    const w = new THREE.Group();
    const felloe = new THREE.Mesh(new THREE.TorusGeometry(r - 0.035, 0.035, 8, 36), frameWood);
    // Bright worn steel: a dark rim read as a rubber tyre already fitted.
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(r - 0.005, 0.016, 6, 40), rimSteel);
    tyre.scale.z = 2.6;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.2, 14), frameWood);
    hub.rotation.x = Math.PI / 2;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.04, 12), iron);
    cap.rotation.x = Math.PI / 2;
    cap.position.z = 0.11;
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6), iron);
    nut.rotation.x = Math.PI / 2;
    nut.position.z = 0.14;
    w.add(felloe, tyre, hub, cap, nut);
    // Iron bands round the hub, either side of the spokes.
    for (const z of [-0.075, 0.075]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(z > 0 ? 0.078 : 0.088, 0.012, 6, 20), iron);
      ring.position.z = z;
      w.add(ring);
    }
    const spokes = 12;
    for (let i = 0; i < spokes; i++) {
      // Thick at the hub, slim at the rim.
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.022, r - 0.1, 7), frameWood);
      const a = (i / spokes) * Math.PI * 2;
      sp.position.set(Math.cos(a) * (r / 2 + 0.01), Math.sin(a) * (r / 2 + 0.01), 0);
      sp.rotation.z = a - Math.PI / 2;
      w.add(sp);
      // Where each spoke meets the felloe, a rivet through the tyre on both faces.
      for (const z of [-0.036, 0.036]) {
        const head = new THREE.Mesh(rivetGeo, iron);
        head.rotation.x = Math.PI / 2;
        head.position.set(Math.cos(a) * (r - 0.035), Math.sin(a) * (r - 0.035), z);
        w.add(head);
      }
    }
    const spin = mergeByMaterial(w);
    // Dark rubber band over the iron tyre, shown once a tyre is fitted.
    const band = cast(new THREE.Mesh(new THREE.TorusGeometry(r + 0.012, 0.024, 6, 40), new THREE.MeshStandardMaterial({ color: '#1b1b1e', roughness: 0.95 })));
    band.scale.z = 2.8;
    band.visible = false;
    spin.add(band);
    const mount = new THREE.Group();
    mount.rotation.y = x > 0 ? Math.PI / 2 : -Math.PI / 2;
    mount.position.set(x, r, z);
    mount.add(spin);
    parent.add(mount);
    // Spinning about the mount's z: the sign makes the wheel roll forward with positive travel.
    wheels.push({ spin, band, r, sign: x > 0 ? 1 : -1, front: parent === frontAxle });
  };
  const track = W / 2 + 0.12;
  const rearWheels = new THREE.Group();
  // Front axle, bolster, wheels and drawbar turn together on the iron turntable.
  const frontAxle = new THREE.Group();
  frontAxle.position.z = frontAxleZ;
  const addTo = (group, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const mesh = cast(new THREE.Mesh(geo, mat));
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    group.add(mesh);
    return mesh;
  };
  for (const sd of [-1, 1]) {
    wheel(rFront, sd * track, 0, frontAxle);
    wheel(rRear, sd * track, rearAxleZ, rearWheels);
  }
  addTo(frontAxle, new THREE.CylinderGeometry(0.035, 0.035, track * 2 + 0.1, 10), iron, 0, rFront, 0, 0, 0, Math.PI / 2);
  add(new THREE.CylinderGeometry(0.035, 0.035, track * 2 + 0.1, 10), iron, 0, rRear, rearAxleZ, 0, 0, Math.PI / 2);
  // Bolsters connect the axles to the bed.
  addTo(frontAxle, new THREE.BoxGeometry(W - 0.1, bedY - rFront - 0.12, 0.12), frameWood, 0, (bedY - 0.14 + rFront) / 2, 0);
  add(new THREE.BoxGeometry(W - 0.1, bedY - rRear - 0.12, 0.12), frameWood, 0, (bedY - 0.14 + rRear) / 2, rearAxleZ);
  add(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 16), iron, 0, bedY - 0.15, frontAxleZ);

  // Drawbar hinged at the front axle: it rests with its tip on the ground and is lifted to be pulled.
  const barLen = 1.9;
  const barRest = Math.asin((rFront - 0.06) / barLen);
  const drawbar = new THREE.Group();
  drawbar.position.set(0, rFront, 0.15);
  drawbar.rotation.x = barRest;
  frontAxle.add(drawbar);
  addTo(drawbar, new THREE.CylinderGeometry(0.035, 0.045, barLen, 8), frameWood, 0, 0, barLen / 2, Math.PI / 2, 0, 0);
  for (const sd of [-1, 1]) addTo(drawbar, new THREE.BoxGeometry(0.03, 0.03, 0.7), iron, sd * 0.06, 0.0, 0.15, 0, sd * 0.12, 0);
  // Wide enough for two farmers pulling side by side.
  addTo(drawbar, new THREE.CylinderGeometry(0.025, 0.025, 1.0, 8), frameWood, 0, 0, barLen, 0, 0, Math.PI / 2);

  // Load: a heap of hay with stray stalks, lashed down with rope, two tied sacks and a slatted crate.
  const hay = new THREE.Group();
  // Inside the sides and the tailgate, and behind the sacks and crate at the front.
  const HAY_X = W / 2 - 0.06, HAY_BACK = -L / 2 + 0.07, HAY_FRONT = 0.5;
  const SX = 1, SY = 0.6, SZ = 1.1;
  const heap = [];
  const blob = (r, x, y, z) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m.side);
    b.scale.set(SX, SY, SZ);
    // Clamped so no blob pokes through a board.
    b.position.set(THREE.MathUtils.clamp(x, -HAY_X + r * SX, HAY_X - r * SX), y, THREE.MathUtils.clamp(z, HAY_BACK + r * SZ, HAY_FRONT - r * SZ));
    hay.add(b);
    heap.push(b);
  };
  // Two rows along the sides, then a ridge down the middle so the load mounds up.
  for (let i = 0; i < 4; i++) {
    for (const side of [-1, 1]) {
      const r = 0.3 + rng() * 0.06;
      blob(r, side * (HAY_X - r) * (0.75 + rng() * 0.25), bedY + 0.14 + rng() * 0.06, HAY_BACK + 0.35 + i * 0.4 + (rng() - 0.5) * 0.1);
    }
  }
  for (let i = 0; i < 3; i++) {
    const r = 0.3 + rng() * 0.05;
    blob(r, (rng() - 0.5) * 0.1, bedY + 0.26 + rng() * 0.05, HAY_BACK + 0.5 + i * 0.45);
  }
  // Stalks poking out of the heap's surface, pointing roughly away from its middle.
  const stalkGeo = new THREE.CylinderGeometry(0.003, 0.005, 0.14, 3).translate(0, 0.07, 0);
  const stalkMats = [m.straw, new THREE.MeshStandardMaterial({ color: '#c9a24a', roughness: 1 }), new THREE.MeshStandardMaterial({ color: '#efd890', roughness: 1 })];
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  const tip = new THREE.Vector3();
  for (let placed = 0, tries = 0; placed < 60 && tries < 600; tries++) {
    const b = heap[Math.floor(rng() * heap.length)];
    const a = rng() * Math.PI * 2, e = 0.05 + rng() * 0.7;
    dir.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
    const r = b.geometry.parameters.radius;
    const stalk = new THREE.Mesh(stalkGeo, stalkMats[placed % stalkMats.length]);
    stalk.position.set(b.position.x + dir.x * r * SX * 0.85, b.position.y + dir.y * r * SY * 0.85, b.position.z + dir.z * r * SZ * 0.85);
    // Leaning out from the heap, with a random droop.
    dir.y += 0.1;
    stalk.quaternion.setFromUnitVectors(up, dir.add(new THREE.Vector3((rng() - 0.5) * 0.6, 0, (rng() - 0.5) * 0.6)).normalize());
    stalk.scale.y = 0.6 + rng() * 0.9;
    // A stalk whose tip would come out through a board is not kept.
    tip.copy(dir).multiplyScalar(0.14 * stalk.scale.y).add(stalk.position);
    if (Math.abs(tip.x) > HAY_X || tip.z < HAY_BACK || tip.z > HAY_FRONT + 0.1) continue;
    hay.add(stalk);
    placed++;
  }
  parts.add(hay);
  // Two ropes pressed over the hay, tied off on the middle rails.
  for (const z of [-0.6, 0.05]) {
    const lash = add(new THREE.TorusGeometry(W / 2 - 0.04, 0.013, 6, 28, Math.PI), cord, 0, bedY + 0.4, z);
    lash.scale.y = 0.27;
    for (const s of [-1, 1]) add(new THREE.TorusGeometry(0.035, 0.012, 6, 12), cord, s * (W / 2 - 0.02), bedY + 0.4, z, Math.PI / 2, 0, 0);
  }
  for (const [x, z, ry] of [[0.32, 0.75, 0.3], [-0.05, 0.85, -0.4]]) {
    const sack = add(new THREE.SphereGeometry(0.22, 14, 10), burlap, x, bedY + 0.2, z, 0, ry, 0);
    sack.scale.set(1, 1.15, 0.8);
    add(new THREE.CylinderGeometry(0.05, 0.09, 0.12, 10), burlap, x, bedY + 0.45, z);
    // The neck gathered and tied with twine, the cut end flared above it.
    add(new THREE.TorusGeometry(0.052, 0.01, 6, 14), cord, x, bedY + 0.43, z, Math.PI / 2, 0, 0);
    add(new THREE.CylinderGeometry(0.07, 0.045, 0.06, 10, 1, true), burlap, x, bedY + 0.53, z);
  }
  // Crate: corner posts and slats with gaps.
  const crate = new THREE.Group();
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const post = new THREE.Mesh(board(0.04, 0.32, 0.04), frameWood);
    post.position.set(cx * 0.18, 0, cz * 0.18);
    crate.add(post);
  }
  for (const y of [-0.1, 0.0, 0.1]) {
    for (const [sx, sz, w, d] of [[0, -0.19, 0.38, 0.015], [0, 0.19, 0.38, 0.015], [-0.19, 0, 0.015, 0.38], [0.19, 0, 0.015, 0.38]]) {
      const slat = new THREE.Mesh(board(w, 0.075, d), planks[Math.floor(rng() * planks.length)]);
      slat.position.set(sx, y, sz);
      crate.add(slat);
    }
  }
  const lid = new THREE.Mesh(board(0.4, 0.02, 0.4), plank);
  lid.position.y = 0.17;
  crate.add(lid);
  crate.position.set(-0.35, bedY + 0.18, 0.95);
  crate.rotation.y = 0.2;
  parts.add(crate);
  // A bucket hung on the side rail between the wheels, clear of the torch at the front corner.
  add(new THREE.TorusGeometry(0.03, 0.008, 6, 12), iron, W / 2 + 0.02, bedY + 0.57, 0.05, 0, Math.PI / 2, 0);
  const bucket = createBucket();
  bucket.scale.setScalar(0.75);
  bucket.position.set(W / 2 + 0.17, bedY + 0.3, 0.05);
  bucket.rotation.z = 0.06;
  parts.add(bucket);

  const cart = mergeByMaterial(parts);
  cart.add(rearWheels, frontAxle);
  return { cart, length: L, frontAxleZ, rearAxleZ, track, bedY, rFront, rRear, wheels, frontAxle, drawbar, barLen, barRest };
}
