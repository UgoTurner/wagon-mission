import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, mulberry32 } from './geography.js';
import { WIND } from '../core/glsl.js';

function barkTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#8c7760';
  g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 1800; i++) {
    const l = 38 + Math.random() * 22;
    g.fillStyle = `hsla(30, 18%, ${l}%, 0.3)`;
    g.fillRect(Math.random() * 256, Math.random() * 512, 3 + Math.random() * 8, 6 + Math.random() * 24);
  }
  // Deep vertical fissures; drawn three times across the seam so the texture tiles horizontally.
  for (let k = 0; k < 16; k++) {
    const x0 = Math.random() * 256;
    const w = 3 + Math.random() * 4;
    const pts = [];
    let x = x0;
    for (let y = -16; y <= 528; y += 16) { pts.push([x, y]); x += (Math.random() - 0.5) * 9; }
    for (const off of [-256, 0, 256]) {
      g.strokeStyle = 'rgba(52, 38, 26, 0.55)';
      g.lineWidth = w;
      g.lineJoin = 'round';
      g.beginPath();
      pts.forEach(([px, py], i) => (i ? g.lineTo(px + off, py) : g.moveTo(px + off, py)));
      g.stroke();
      g.strokeStyle = 'rgba(190, 170, 140, 0.18)';
      g.lineWidth = 2;
      g.beginPath();
      pts.forEach(([px, py], i) => (i ? g.lineTo(px + off + w, py) : g.moveTo(px + off + w, py)));
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  // Fissures don't line up top-to-bottom; mirroring hides the horizontal seam.
  t.wrapT = THREE.MirroredRepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function leafTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  // Few, large leaves keep enough coverage in low mip levels to avoid shimmering.
  for (let i = 0; i < 24; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 80;
    const x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r;
    g.save();
    g.translate(x, y);
    g.rotate(Math.random() * Math.PI * 2);
    const len = 28 + Math.random() * 12, w = 15 + Math.random() * 5;
    const light = 55 + Math.random() * 9;
    g.fillStyle = `hsl(${88 + Math.random() * 18}, ${42 + Math.random() * 15}%, ${light}%)`;
    g.beginPath();
    g.moveTo(-len, 0);
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, lx = -len + t * len * 2, lw = Math.sin(t * Math.PI) * w;
      g.quadraticCurveTo(lx - 3, -lw - 1, lx, -lw);
    }
    for (let k = 6; k >= 0; k--) {
      const t = k / 6, lx = -len + t * len * 2, lw = Math.sin(t * Math.PI) * w;
      g.quadraticCurveTo(lx + 3, lw + 1, lx, lw);
    }
    g.fill();
    g.strokeStyle = `hsla(70, 45%, ${light + 8}%, 0.35)`;
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(-len, 0); g.lineTo(len * 0.9, 0); g.stroke();
    g.restore();
  }
  // Outside the leaves the canvas holds black, and stray colours where its own smoothing left a trace:
  // sampled at a leaf's edge they drew a rim around it. Leaf green everywhere, the cut-out left to alpha.
  const img = g.getImageData(0, 0, c.width, c.height), px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 250) { px[i] = 122; px[i + 1] = 184; px[i + 2] = 104; }
  }
  const t = new THREE.DataTexture(px, c.width, c.height);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Tapered tube along a curve. Frames use parallel transport (no Frenet flips, so no twisting),
// the seam normals are welded, and the tip is closed with a small cap.
export function taperedTube(points, r0, r1, rng, { segs = 10, radial = 10, flare = 0, flareRange = [0, 0.18] } = {}) {
  const curve = new THREE.CatmullRomCurve3(points);
  const length = curve.getLength();
  const T = [], N = [], B = [];
  for (let i = 0; i <= segs; i++) T.push(curve.getTangentAt(i / segs).normalize());
  const ref = Math.abs(T[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  N.push(new THREE.Vector3().crossVectors(T[0], ref).normalize());
  for (let i = 1; i <= segs; i++) {
    const n = N[i - 1].clone().addScaledVector(T[i], -N[i - 1].dot(T[i])).normalize();
    N.push(n);
  }
  for (let i = 0; i <= segs; i++) B.push(new THREE.Vector3().crossVectors(T[i], N[i]));

  const pos = [], uv = [], idx = [];
  const P = new THREE.Vector3(), v = new THREE.Vector3();
  const bumps = Array.from({ length: radial }, () => 0.92 + rng() * 0.16);
  const uRepeat = Math.max(1, Math.round(r0 * 3));
  const radiusAt = (t) => {
    let r = THREE.MathUtils.lerp(r0, r1, Math.pow(t, 0.8));
    if (flare > 0) r *= 1 + flare * Math.pow(1 - THREE.MathUtils.smoothstep(t, flareRange[0], flareRange[1]), 2);
    return r;
  };
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, P);
    const r = radiusAt(t);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      // j % radial: the closing vertex must match the first one, or the seam splits open.
      const k = bumps[j % radial] * (1 + 0.05 * Math.sin(t * 9 + (j % radial) * 1.7));
      v.copy(N[i]).multiplyScalar(Math.cos(a) * r * k).addScaledVector(B[i], Math.sin(a) * r * k).add(P);
      pos.push(v.x, v.y, v.z);
      uv.push((j / radial) * uRepeat, (t * length) / 2.2);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      // Counter-clockwise seen from outside, so the outer wall is the front face.
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  // Tip cap.
  const tip = pos.length / 3;
  curve.getPointAt(1, P).addScaledVector(T[segs], radiusAt(1) * 0.6);
  pos.push(P.x, P.y, P.z);
  uv.push(0.5, (length / 2.2) + 0.1);
  const last = segs * (radial + 1);
  for (let j = 0; j < radial; j++) idx.push(last + j, last + j + 1, tip);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  for (let i = 0; i <= segs; i++) {
    const a = i * (radial + 1), b = a + radial;
    v.set(nrm.getX(a) + nrm.getX(b), nrm.getY(a) + nrm.getY(b), nrm.getZ(a) + nrm.getZ(b)).normalize();
    nrm.setXYZ(a, v.x, v.y, v.z);
    nrm.setXYZ(b, v.x, v.y, v.z);
  }
  return { geo: g, curve, radiusAt };
}

// groundLocal(x, z) gives the terrain height in the tree's local space, so roots hug slopes.
function growOak(rng, groundLocal) {
  const parts = [];
  const clusters = [];
  const up = new THREE.Vector3(0, 1, 0);
  const trunkH = 4.2 + rng() * 1.5;
  const baseR = 0.8 + rng() * 0.25;
  const lean = new THREE.Vector3((rng() - 0.5) * 0.8, 0, (rng() - 0.5) * 0.8);
  const top = new THREE.Vector3(lean.x, trunkH, lean.z);
  // Sink the trunk base below the lowest ground around it so it never floats on a slope.
  let lowestGround = 0;
  for (let a = 0; a < 8; a++) lowestGround = Math.min(lowestGround, groundLocal(Math.cos(a) * baseR * 1.4, Math.sin(a) * baseR * 1.4));
  // The lower trunk stays straight and centred on the roots; the lean only starts above head height.
  const bottom = Math.min(-0.8, lowestGround - 0.4);
  const trunkPts = [
    new THREE.Vector3(0, bottom, 0),
    new THREE.Vector3(0, 0.6, 0),
    new THREE.Vector3(0, 1.6, 0),
    new THREE.Vector3(lean.x * 0.35 + (rng() - 0.5) * 0.2, trunkH * 0.6, lean.z * 0.35),
    new THREE.Vector3(lean.x * 0.75, trunkH * 0.85, lean.z * 0.75),
    top.clone().addScaledVector(up, 0.8),
  ];
  const trunkLen = new THREE.CatmullRomCurve3(trunkPts).getLength();
  const groundT = -bottom / trunkLen;
  const trunk = taperedTube(trunkPts, baseR, baseR * 0.4, rng, {
    segs: 22, radial: 20, flare: 0.35, flareRange: [groundT, groundT + 1.6 / trunkLen],
  });
  parts.push(trunk.geo);

  // Buttress roots: start inside the trunk and dive into the ground.
  const roots = 5 + Math.floor(rng() * 3);
  for (let i = 0; i < roots; i++) {
    const a = (i / roots) * Math.PI * 2 + rng() * 0.5;
    const d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const len = 1.2 + rng() * 1.0;
    const at = (dist, above) => {
      const p = new THREE.Vector3(0, 0, 0).addScaledVector(d, dist);
      p.y = groundLocal(p.x, p.z) + above;
      return p;
    };
    // Root tops start low and thin enough to stay fully inside the trunk wall.
    parts.push(taperedTube([
      at(baseR * 0.25, 0.85),
      at(baseR * 0.85, 0.3),
      at(baseR + len * 0.55, 0.0),
      at(baseR + len, -0.45),
    ], baseR * 0.36, 0.05, rng, { segs: 10, radial: 10 }).geo);
  }

  const branch = (start, dir, len, r, depth) => {
    const side = new THREE.Vector3().crossVectors(dir, up);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    side.normalize();
    // Start on the parent's axis: the base ring stays inside the parent instead of poking out the far side.
    const pts = [start.clone()];
    for (let k = 1; k <= 3; k++) {
      const p = start.clone().addScaledVector(dir, (len * k) / 3);
      p.addScaledVector(side, (rng() - 0.5) * len * 0.16).addScaledVector(up, (rng() - 0.35) * len * 0.12);
      pts.push(p);
    }
    const tube = taperedTube(pts, r, r * 0.22, rng, { segs: 10, radial: depth > 1 ? 12 : 8, flare: 0.12 });
    parts.push(tube.geo);
    const end = pts[3];
    if (depth === 0 || r < 0.07) {
      clusters.push({ c: end.clone().addScaledVector(up, 0.5), r: 2.1 + rng() * 1.2 });
      return;
    }
    const kids = 2 + (rng() < 0.45 ? 1 : 0);
    for (let i = 0; i < kids; i++) {
      const d = dir.clone()
        .applyAxisAngle(up, (rng() - 0.5) * 1.6)
        .addScaledVector(up, 0.25 + rng() * 0.3)
        .normalize();
      const t = 0.5 + rng() * 0.4;
      const s = tube.curve.getPointAt(t);
      branch(s, d, len * (0.62 + rng() * 0.15), tube.radiusAt(t) * 0.8, depth - 1);
    }
    if (rng() < 0.6) clusters.push({ c: end.clone(), r: 1.7 + rng() * 1.0 });
  };

  const mains = 4 + Math.floor(rng() * 2);
  for (let i = 0; i < mains; i++) {
    const a = (i / mains) * Math.PI * 2 + rng() * 0.6;
    const e = 0.45 + rng() * 0.35;
    const dir = new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e));
    const t = 0.72 + rng() * 0.2;
    branch(trunk.curve.getPointAt(t), dir, 4.5 + rng() * 2, trunk.radiusAt(t) * 0.72, 2);
  }
  branch(top.clone(), new THREE.Vector3((rng() - 0.5) * 0.3, 1, (rng() - 0.5) * 0.3).normalize(), 4, baseR * 0.4, 2);

  const wood = BufferGeometryUtils.mergeGeometries(parts);
  paintMoss(wood);
  return { wood, clusters, trunkR: baseR };
}

// Cheap value noise from a hash: patchy moss without touching the tree's rng (shapes stay the same).
const hash3 = (x, y, z) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); };
function patch(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const s = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(ix + dx, iy + dy, iz + dz);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), s(fx)), lerp(c(0, 1, 0), c(1, 1, 0), s(fx)), s(fy)),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), s(fx)), lerp(c(0, 1, 1), c(1, 1, 1), s(fx)), s(fy)), s(fz));
}

// Vertex colours over the bark: damp dark wood at the foot, moss climbing the lower trunk on one side
// and lying on the tops of the big limbs, pale lichen here and there.
const MOSS = new THREE.Color('#8fb24a'), DAMP = new THREE.Color('#7a6d60'), LICHEN = new THREE.Color('#d7dcc4');
function paintMoss(geo) {
  const pos = geo.attributes.position, nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const { smoothstep } = THREE.MathUtils;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), ny = nrm.getY(i), nx = nrm.getX(i);
    const p = patch(x * 1.6, y * 1.6, z * 1.6) * 0.65 + patch(x * 5, y * 5, z * 5) * 0.35;
    c.setRGB(1, 1, 1);
    c.lerp(DAMP, (1 - smoothstep(y, -0.3, 0.6)) * 0.6);
    // Moss favours one side of the trunk (the shaded one) and thins out with height.
    const low = (1 - smoothstep(y, 0.2, 2.2)) * (0.55 + 0.45 * -nx);
    // On limbs it settles on the upper faces only.
    const top = y > 3 ? smoothstep(ny, 0.45, 0.85) * 0.9 : 0;
    const moss = smoothstep(p * Math.max(low, top) * 1.2 + (p - 0.5) * 0.4, 0.26, 0.48);
    c.lerp(MOSS, moss * 0.9);
    const lichen = smoothstep(patch(x * 7 + 9, y * 7, z * 7), 0.78, 0.84) * (y > 0.8 ? 0.55 : 0);
    c.lerp(LICHEN, lichen * (1 - moss));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}

// A few mushrooms in the roots: cap, gills and stem, merged into one mesh for every tree.
const CAP_COLORS = ['#b5562f', '#c9a571', '#8f5a35'];
function mushrooms(rng, tree, trunkR, groundLocal, out) {
  const n = rng() < 0.55 ? 2 + Math.floor(rng() * 4) : 0;
  const a0 = rng() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = a0 + (rng() - 0.5) * 1.4, d = trunkR * (1.05 + rng() * 0.5);
    const x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.6 + rng() * 0.7;
    const y = groundLocal(x, z);
    const stem = new THREE.CylinderGeometry(0.025 * s, 0.035 * s, 0.12 * s, 7).translate(0, 0.06 * s, 0);
    const cap = new THREE.SphereGeometry(0.08 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 0.7, 1).translate(0, 0.11 * s, 0);
    const gills = new THREE.CircleGeometry(0.075 * s, 10).rotateX(Math.PI / 2).translate(0, 0.112 * s, 0);
    const m = new THREE.Matrix4().makeRotationY(rng() * 6.28).premultiply(new THREE.Matrix4().makeRotationZ((rng() - 0.5) * 0.3))
      .setPosition(x, y - 0.01, z).premultiply(tree.matrixWorld);
    const capColor = new THREE.Color(CAP_COLORS[Math.floor(rng() * CAP_COLORS.length)]);
    for (const [g, col] of [[stem, new THREE.Color('#ece3cf')], [cap, capColor], [gills, new THREE.Color('#d9c6a6')]]) {
      const geo = g.toNonIndexed();
      geo.deleteAttribute('uv');
      geo.applyMatrix4(m);
      const cols = new Float32Array(geo.attributes.position.count * 3);
      for (let k = 0; k < cols.length; k += 3) cols.set([col.r, col.g, col.b], k);
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      out.push(geo);
    }
  }
}

export function createTrees(spots, uniforms) {
  const group = new THREE.Group();
  const colliders = [];
  const barkMap = barkTexture();
  const bark = new THREE.MeshStandardMaterial({ map: barkMap, bumpMap: barkMap, bumpScale: 3, roughness: 0.95, vertexColors: true });
  const shrooms = [];

  const shadowProxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  const leafInstances = [];
  spots.forEach((s, i) => {
    const rng = mulberry32(1000 + i * 77);
    const y = heightAt(s.x, s.z);
    const scale = s.scale ?? 1;
    const tree = new THREE.Group();
    tree.position.set(s.x, y, s.z);
    tree.rotation.y = mulberry32(5000 + i)() * Math.PI * 2;
    tree.scale.setScalar(scale);
    tree.updateMatrixWorld(true);
    const local = new THREE.Vector3();
    const groundLocal = (x, z) => {
      local.set(x, 0, z).applyMatrix4(tree.matrixWorld);
      return (heightAt(local.x, local.z) - y) / scale;
    };
    const oak = growOak(rng, groundLocal);
    const wood = new THREE.Mesh(oak.wood, bark);
    wood.castShadow = true;
    wood.receiveShadow = true;
    tree.add(wood);
    group.add(tree);
    tree.updateMatrixWorld(true);

    // Crown bounds, used to shade inner/lower leaves darker (cheap ambient occlusion).
    // Canopy shadows come from cheap proxy blobs: invisible in the colour pass, but rendered into the shadow map.
    const blobs = oak.clusters.map((cl) => {
      const g = new THREE.IcosahedronGeometry(cl.r * 0.8, 1);
      g.translate(cl.c.x, cl.c.y, cl.c.z);
      return g;
    });
    const proxy = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(blobs), shadowProxyMat);
    proxy.castShadow = true;
    tree.add(proxy);

    const crown = new THREE.Box3();
    oak.clusters.forEach((cl) => crown.expandByPoint(cl.c));
    const crownCenter = crown.getCenter(new THREE.Vector3());
    const crownSize = crown.getSize(new THREE.Vector3()).length() * 0.5 + 2;

    const dir = new THREE.Vector3(), p = new THREE.Vector3();
    // Each tree its own shade of green, a touch warmer or cooler than its neighbours.
    const treeHue = (mulberry32(7000 + i)() - 0.5) * 0.04;
    for (const cl of oak.clusters) {
      const n = Math.round(cl.r * cl.r * 8.5);
      for (let k = 0; k < n; k++) {
        dir.set(rng() - 0.5, rng() - 0.38, rng() - 0.5).normalize();
        const depth = 1 - Math.pow(rng(), 2) * 0.7;
        p.copy(cl.c).addScaledVector(dir, cl.r * depth);
        const fromCrown = p.clone().sub(crownCenter);
        const outer = THREE.MathUtils.clamp(fromCrown.length() / crownSize, 0, 1);
        const nrm = fromCrown.normalize().lerp(dir, 0.5).add(new THREE.Vector3(0, 0.35, 0)).normalize().transformDirection(tree.matrixWorld);
        p.applyMatrix4(tree.matrixWorld);
        leafInstances.push({
          p: p.clone(),
          n: nrm,
          shade: THREE.MathUtils.clamp(0.25 + depth * 0.35 + outer * 0.3 + nrm.y * 0.25, 0, 1),
          s: (2.4 + rng() * 1.1) * scale,
          hue: rng(), treeHue,
          rot: [rng() * 6.28, rng() * 6.28, rng() * 6.28],
        });
      }
    }
    colliders.push({ x: s.x, z: s.z, r: oak.trunkR * scale + 0.3 });
    mushrooms(mulberry32(9000 + i * 31), tree, oak.trunkR, groundLocal, shrooms);
  });

  group.add(buildLeafMesh(leafInstances, leafMaterial(uniforms)));
  if (shrooms.length) {
    const mesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(shrooms), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return { group, colliders };
}

// A slim ash for felling: its own group (trunk, a few limbs, a leaf crown) pivoting at the base so it
// can topple. Leaves are in the group's space so they fall with it.
export function createFellableTree(x, z, uniforms, seed, { height = 8, radius = 0.26 } = {}) {
  const rng = mulberry32(seed);
  const tree = new THREE.Group();
  tree.position.set(x, heightAt(x, z) - 0.05, z);
  const bark = new THREE.MeshStandardMaterial({ map: sharedBark(), bumpMap: sharedBark(), bumpScale: 2, roughness: 0.95, color: '#c9bfae' });
  const parts = [];
  const lean = new THREE.Vector3((rng() - 0.5) * 0.4, 0, (rng() - 0.5) * 0.4);
  const trunkPts = [0, 0.3, 0.6, 1].map((k) => new THREE.Vector3(lean.x * k * k, k * height, lean.z * k * k));
  const trunk = taperedTube(trunkPts, radius, radius * 0.25, rng, { segs: 12, flare: 0.5, flareRange: [0, 0.08] });
  parts.push(trunk.geo);
  const clusters = [];
  for (let i = 0; i < 5; i++) {
    const t = 0.45 + i * 0.1 + rng() * 0.05;
    const a = i * 2.4 + rng();
    const base = trunk.curve.getPointAt(t);
    const dir = new THREE.Vector3(Math.cos(a), 0.9 + rng() * 0.5, Math.sin(a)).normalize();
    const len = height * (0.28 - i * 0.03);
    const end = base.clone().addScaledVector(dir, len);
    const mid = base.clone().lerp(end, 0.5).add(new THREE.Vector3(0, len * 0.1, 0));
    parts.push(taperedTube([base, mid, end], trunk.radiusAt(t) * 0.5, 0.02, rng, { segs: 5, radial: 6 }).geo);
    clusters.push({ c: end, r: 1.3 + rng() * 0.5 });
  }
  clusters.push({ c: trunk.curve.getPointAt(1).add(new THREE.Vector3(0, 0.4, 0)), r: 1.7 });
  const wood = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(parts), bark);
  wood.castShadow = true;
  wood.receiveShadow = true;
  tree.add(wood);

  const leaves = [];
  const crownCenter = new THREE.Vector3(0, height * 0.85, 0);
  const dir = new THREE.Vector3(), p = new THREE.Vector3();
  for (const cl of clusters) {
    const n = Math.round(cl.r * cl.r * 9);
    for (let k = 0; k < n; k++) {
      dir.set(rng() - 0.5, rng() - 0.38, rng() - 0.5).normalize();
      const depth = 1 - Math.pow(rng(), 2) * 0.7;
      p.copy(cl.c).addScaledVector(dir, cl.r * depth);
      const out = p.clone().sub(crownCenter);
      const nrm = out.clone().normalize().lerp(dir, 0.5).add(new THREE.Vector3(0, 0.35, 0)).normalize();
      leaves.push({ p: p.clone(), n: nrm, shade: THREE.MathUtils.clamp(0.3 + depth * 0.35 + nrm.y * 0.25, 0, 1), s: 2.0 + rng() * 0.9, hue: rng(), rot: [rng() * 6.28, rng() * 6.28, rng() * 6.28] });
    }
  }
  const crown = buildLeafMesh(leaves, leafMaterial(uniforms), { light: '#eef7b8', dark: '#9cb46e' });
  // Instances are placed in the tree's own space, so the bounds must follow the falling group.
  crown.frustumCulled = false;
  tree.add(crown);
  return { tree, trunkR: radius, height };
}

let barkShared = null;
export const sharedBark = () => (barkShared ??= barkTexture());

// Shared by tree crowns and bushes.
export function leafMaterial(uniforms) {
  const leafMat = new THREE.MeshLambertMaterial({
    map: leafTexture(),
    // No alpha-to-coverage: its half-covered edge pixels let the bright sky through, a pale rim round every leaf.
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    emissive: '#24380f',
  });
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nattribute vec3 aLeafNormal;\n${WIND}`)
      // Normals point out of the canopy so the crown shades like one soft volume.
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = transpose(mat3(instanceMatrix)) * aLeafNormal;')
      // Cards face the camera (random spin in their plane): a flat card seen edge-on used to read as a
      // long thin "javelin" through the crown. They face where it stands, not where it looks: turning
      // the view then leaves every card still, where it used to reshuffle them all.
      .replace(
        '#include <project_vertex>',
        `vec4 leafCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        // Spin is hashed from the rest position: hashing the wind-displaced one re-rolled it every frame.
        float spin = fract(sin(dot(leafCenter.xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 6.2831;
        {
          vec3 rw = leafCenter.xyz;
          // Per-leaf flutter fades with distance: sub-pixel motion only reads as flicker.
          float near = 1.0 - smoothstep(20.0, 60.0, distance(rw, cameraPosition));
          vec3 w = vec3(sin(uTime * 1.9 + rw.x * 0.7 + rw.y), sin(uTime * 2.6 + rw.z * 0.9) * 0.5, sin(uTime * 1.4 + rw.z * 0.5 + rw.x * 0.3)) * 0.025 * near;
          // The crown leans with the same gusts that cross the grass below.
          float sway = windGust(rw.xz, uTime) * clamp((rw.y - 4.0) / 12.0, 0.0, 1.0);
          w.xz += WIND_DIR * sway * 0.12;
          leafCenter.xyz += w;
        }
        float leafSize = length(instanceMatrix[0].xyz);
        vec2 corner = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * position.xy * leafSize;
        vec3 toCam = normalize(cameraPosition - leafCenter.xyz);
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), toCam) + vec3(1e-4, 0.0, 0.0));
        leafCenter.xyz += side * corner.x + cross(toCam, side) * corner.y;
        vec4 mvPosition = viewMatrix * leafCenter;
        gl_Position = projectionMatrix * mvPosition;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      // Keep alpha coverage stable in lower mip levels (otherwise distant leaves thin out and sparkle).
      .replace(
        '#include <alphatest_fragment>',
        `{
          vec2 texel = vMapUv * vec2(textureSize(map, 0));
          vec2 dx = dFdx(texel), dy = dFdy(texel);
          float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
          diffuseColor.a *= 1.0 + mip * 0.3;
          diffuseColor.a = clamp((diffuseColor.a - 0.5) / max(fwidth(diffuseColor.a), 1e-4) + 0.5, 0.0, 1.0);
          if (diffuseColor.a < 0.5) discard;
        }`
      );
  };
  return leafMat;
}

// instances: [{ p, n, shade, s, hue }] in world space; returns one camera-facing leaf-card mesh.
export function buildLeafMesh(leafInstances, leafMat, palette = { light: '#f2f9c8', dark: '#a3bb7c' }) {
  const leafGeo = new THREE.PlaneGeometry(1, 1);
  const count = leafInstances.length;
  const normals = new Float32Array(count * 3);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), e = new THREE.Euler();
  const col = new THREE.Color(), light = new THREE.Color(palette.light), dark = new THREE.Color(palette.dark);
  leafInstances.forEach((l, i) => {
    e.set(...l.rot);
    q.setFromEuler(e);
    sc.setScalar(l.s);
    leaves.setMatrixAt(i, m4.compose(l.p, q, sc));
    col.copy(dark).lerp(light, l.shade).offsetHSL((l.hue - 0.5) * 0.035 + (l.treeHue ?? 0), 0, 0);
    leaves.setColorAt(i, col);
    normals.set([l.n.x, l.n.y, l.n.z], i * 3);
  });
  leafGeo.setAttribute('aLeafNormal', new THREE.InstancedBufferAttribute(normals, 3));
  leaves.castShadow = false;
  // Self-shadowing on swaying cards was the main source of leaf flicker; shading is baked in colour instead.
  leaves.receiveShadow = false;
  leaves.computeBoundingSphere();
  return leaves;

}
