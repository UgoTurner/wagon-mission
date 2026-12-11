import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, passX, trailX, inPlay, peakAmount, PASS, PASS_HALF, mulberry32 } from './geography.js';
import { taperedTube, sharedBark, leafMaterial, buildLeafMesh } from './trees.js';

const paint = (geo, color) => {
  const c = new THREE.Color(color), cols = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < cols.length; i += 3) cols.set([c.r, c.g, c.b], i);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  return geo;
};

// A low-poly fir, 1 m tall at scale 1: a trunk and stacked tiers of needles, lighter towards the tip.
function firGeometry(rng, tiers) {
  const parts = [paint(new THREE.CylinderGeometry(0.02, 0.035, 0.3, 5).translate(0, 0.1, 0), '#5a4330')];
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = 0.36 * (1 - t * 0.75) * (0.9 + rng() * 0.2), h = 0.38 * (1 - t * 0.35);
    const cone = new THREE.ConeGeometry(r, h, 7, 1).toNonIndexed();
    const p = cone.attributes.position;
    // Ragged tier rims.
    for (let k = 0; k < p.count; k++) if (p.getY(k) < 0) p.setXYZ(k, p.getX(k) * (0.85 + rng() * 0.3), p.getY(k) - rng() * 0.04, p.getZ(k) * (0.85 + rng() * 0.3));
    cone.rotateY(rng() * Math.PI);
    cone.translate(0, 0.2 + t * 0.72 + h / 2, 0);
    parts.push(paint(cone, new THREE.Color('#2f5a2c').lerp(new THREE.Color('#5d8a3c'), t * 0.7)));
  }
  const geo = BufferGeometryUtils.mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); g.deleteAttribute('normal'); return g.index ? g.toNonIndexed() : g; }));
  geo.computeVertexNormals();
  return geo;
}

// A dead, gnarled tree, ~1 m tall at scale 1: twisted trunk, crooked bare limbs.
function deadTreeGeometry(rng) {
  const parts = [];
  const lean = () => (rng() - 0.5) * 0.18;
  const trunkPts = [0, 0.3, 0.6, 0.85, 1].map((k, i) => new THREE.Vector3(i ? lean() * k * 2 : 0, k * 0.75 - (i ? 0 : 0.08), i ? lean() * k * 2 : 0));
  const trunk = taperedTube(trunkPts, 0.06, 0.012, rng, { segs: 12, radial: 8, flare: 0.8, flareRange: [0, 0.15] });
  parts.push(trunk.geo);
  const up = new THREE.Vector3(0, 1, 0);
  const limb = (start, dir, len, r, depth) => {
    const pts = [start.clone()];
    for (let k = 1; k <= 3; k++) {
      // Crooked: each joint kinks off, the tips droop.
      const p = pts[k - 1].clone().addScaledVector(dir, len / 3);
      p.x += (rng() - 0.5) * len * 0.35; p.z += (rng() - 0.5) * len * 0.35; p.y -= k * k * len * 0.03;
      pts.push(p);
    }
    const tube = taperedTube(pts, r, r * 0.15, rng, { segs: 6, radial: 5 });
    parts.push(tube.geo);
    if (depth === 0) return;
    for (let i = 0; i < 2; i++) {
      const t = 0.45 + rng() * 0.45;
      const d = dir.clone().applyAxisAngle(up, (rng() - 0.5) * 2.2).addScaledVector(up, (rng() - 0.3) * 0.6).normalize();
      limb(tube.curve.getPointAt(t), d, len * 0.6, tube.radiusAt(t) * 0.75, depth - 1);
    }
  };
  const n = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < n; i++) {
    const t = 0.45 + (i / n) * 0.5;
    const a = rng() * Math.PI * 2, e = 0.1 + rng() * 0.5;
    limb(trunk.curve.getPointAt(t), new THREE.Vector3(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), 0.32 + rng() * 0.15, trunk.radiusAt(t) * 0.7, 2);
  }
  return BufferGeometryUtils.mergeGeometries(parts);
}

// One InstancedMesh per geometry variant: [{ x, z, s, yaw, tilt?, tint? }] spread over the variants.
function instance(geos, mat, list, rng) {
  const byGeo = geos.map(() => []);
  list.forEach((t) => byGeo[Math.floor(rng() * geos.length)].push(t));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  return geos.map((geo, i) => {
    const mesh = new THREE.InstancedMesh(geo, mat, byGeo[i].length);
    byGeo[i].forEach((t, k) => {
      e.set(t.tilt?.[0] ?? 0, t.yaw, t.tilt?.[1] ?? 0);
      // Sunk a little, so the foot never floats on a slope.
      mesh.setMatrixAt(k, m4.compose(p.set(t.x, heightAt(t.x, t.z) - 0.03 * t.s, t.z), q.setFromEuler(e), s.setScalar(t.s)));
      mesh.setColorAt(k, c.set(t.tint ?? '#ffffff'));
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  });
}

// Steepness of the ground at (x, z), as rise over run.
const slope = (x, z) => Math.hypot(heightAt(x + 1, z) - heightAt(x - 1, z), heightAt(x, z + 1) - heightAt(x, z - 1)) / 2;

// Level 4 runs along the edge of a forest: firs up the valley sides, thicker towards the col, ferns at
// their feet. Past the col the trees turn dark and dead around a track into the next level's woods.
// All of it out of play, but the ferns, which nothing collides with.
export function createForest(uniforms) {
  const rng = mulberry32(8080);
  const group = new THREE.Group();
  const firs = [], darkFirs = [], dead = [], ferns = [[], []];
  const offPlay = (x, z) => !inPlay(x, z) && !inPlay(x + 2.5, z) && !inPlay(x - 2.5, z) && !inPlay(x, z + 2.5);

  // The edge: a jittered 4 m grid over both valley sides, from the river's far meadow to the col.
  for (let z = -146; z > PASS.col - 14; z -= 4) {
    for (let d = PASS_HALF + 9; d < PASS_HALF + 60; d += 4) {
      for (const side of [-1, 1]) {
        const x = passX(z) + side * (d + (rng() - 0.5) * 3.5), zz = z + (rng() - 0.5) * 3.5;
        const dense = THREE.MathUtils.smoothstep(Math.abs(x - passX(zz)), PASS_HALF + 9, PASS_HALF + 26) * THREE.MathUtils.lerp(0.35, 0.85, THREE.MathUtils.smoothstep(-zz, 150, 235));
        if (rng() > dense || !offPlay(x, zz) || peakAmount(x, zz) > 0.42 || heightAt(x, zz) > 75 || slope(x, zz) > 2.2) continue;
        const s = 6 + rng() * 7;
        firs.push({ x, z: zz, s, yaw: rng() * 6.28, tint: new THREE.Color('#ffffff').offsetHSL((rng() - 0.5) * 0.04, 0, (rng() - 0.5) * 0.12) });
      }
    }
  }

  // The dark woods: dense black firs and dead trees all round the track, which they close over further in.
  for (let z = -254; z > -300; z -= 3.2) {
    for (let d = -55; d < 55; d += 3.2) {
      const x = trailX(z) + d + (rng() - 0.5) * 2.6, zz = z + (rng() - 0.5) * 2.6;
      const fromTrack = Math.abs(x - trailX(zz));
      // The opening narrows with depth: wide at the mouth, swallowed by the trees past the bend.
      const open = THREE.MathUtils.lerp(9, 2, THREE.MathUtils.smoothstep(-zz, 266, 292));
      if (fromTrack < open || !offPlay(x, zz) || peakAmount(x, zz) > 0.45 || rng() > 0.8) continue;
      if (rng() < 0.22) dead.push({ x, z: zz, s: 9 + rng() * 7, yaw: rng() * 6.28, tilt: [(rng() - 0.5) * 0.2, (rng() - 0.5) * 0.2] });
      else darkFirs.push({ x, z: zz, s: 11 + rng() * 9, yaw: rng() * 6.28, tint: new THREE.Color('#ffffff').offsetHSL(0, 0, (rng() - 0.5) * 0.1) });
    }
  }
  // Two great dead trees either side of the way in, leaning over it.
  for (const side of [-1, 1]) {
    const z = -268, x = trailX(z) + side * 6.5;
    dead.push({ x, z, s: 17, yaw: rng() * 6.28, tilt: [0, side * 0.22] });
  }
  // A fallen trunk across the track, where the play area ends.
  const logZ = PASS.end + 1.5, logX = trailX(logZ);
  // Its ends bedded in the banks of the track.
  const logY = heightAt(logX, logZ) + 0.4;
  const log = taperedTube([
    new THREE.Vector3(logX - 5.5, logY + 0.3, logZ - 0.7),
    new THREE.Vector3(logX, logY, logZ),
    new THREE.Vector3(logX + 5.5, logY + 0.25, logZ + 0.5),
], 0.5, 0.3, rng, { segs: 14, radial: 10 });

  const firMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const firGeos = [5, 6, 7].map((tiers) => firGeometry(rng, tiers));
  instance(firGeos, firMat, firs, rng).forEach((m) => group.add(m));
  const darkMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, color: '#8a9c90' });
  instance(firGeos, darkMat, darkFirs, rng).forEach((m) => group.add(m));
  const deadMat = new THREE.MeshStandardMaterial({ map: sharedBark(), bumpMap: sharedBark(), bumpScale: 2, roughness: 1, color: '#575049' });
  instance([0, 1, 2, 3].map(() => deadTreeGeometry(rng)), deadMat, dead, rng).forEach((m) => group.add(m));
  const logMesh = new THREE.Mesh(log.geo, deadMat);
  logMesh.castShadow = logMesh.receiveShadow = true;
  group.add(logMesh);

  // Ferns along the foot of the valley sides, clear of the lane, and in the dark woods' mouth.
  const fernClump = (x, z, dark) => {
    const y = heightAt(x, z), n = 14 + Math.floor(rng() * 10);
    for (let k = 0; k < n; k++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 0.9;
      const p = new THREE.Vector3(x + Math.cos(a) * r, y + 0.1 + rng() * 0.3, z + Math.sin(a) * r);
      const nrm = new THREE.Vector3(Math.cos(a), 1.2, Math.sin(a)).normalize();
      ferns[dark ? 1 : 0].push({ p, n: nrm, shade: 0.25 + rng() * 0.6, s: 0.35 + rng() * 0.25, hue: rng(), rot: [0, 0, 0] });
    }
  };
  for (let i = 0; i < 260; i++) {
    const z = -150 - rng() * (-150 - (PASS.col - 12)), side = rng() < 0.5 ? -1 : 1;
    const x = passX(z) + side * (PASS_HALF + 1 + rng() * 18);
    if (Math.abs(x - passX(z)) < PASS_HALF + 3 && rng() < 0.6) continue;
    if (peakAmount(x, z) > 0.4 || slope(x, z) > 1.6) continue;
    fernClump(x, z, z < -250);
  }
  const leafMat = leafMaterial(uniforms);
  group.add(buildLeafMesh(ferns[0], leafMat, { light: '#8fae63', dark: '#3c5a2c' }));
  group.add(buildLeafMesh(ferns[1], leafMat, { light: '#4e5c40', dark: '#1c251a' }));

  // A broken trunk at the mouth of the woods, just past the col's flag: the rope goes round it like round
  // the oak of level 1, a pulley to haul the wagon up the last of the climb.
  const stumpZ = PASS.col - 10, stumpX = passX(stumpZ) + 2.5, stumpR = 0.45;
  const sy = heightAt(stumpX, stumpZ);
  const stumpParts = [taperedTube([
    new THREE.Vector3(stumpX, sy - 0.4, stumpZ),
    new THREE.Vector3(stumpX + 0.03, sy + 0.6, stumpZ - 0.02),
    new THREE.Vector3(stumpX + 0.08, sy + 1.35, stumpZ - 0.05),
  ], stumpR * 1.15, stumpR * 0.9, rng, { segs: 8, radial: 12, flare: 0.5, flareRange: [0, 0.3] }).geo];
  // Splinters where it snapped.
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rng() * 0.6, h = 0.25 + rng() * 0.45;
    const splinter = new THREE.ConeGeometry(0.12, h, 4).translate(0, h / 2, 0)
      .rotateZ((rng() - 0.5) * 0.4).translate(stumpX + 0.08 + Math.cos(a) * stumpR * 0.6, sy + 1.3, stumpZ - 0.05 + Math.sin(a) * stumpR * 0.6);
    stumpParts.push(splinter.toNonIndexed());
  }
  const stumpMesh = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(stumpParts.map((g) => { g.deleteAttribute('uv'); g.deleteAttribute('normal'); return g.index ? g.toNonIndexed() : g; })),
    // Paler than the dead trees around: it has to be found in the gloom.
    new THREE.MeshStandardMaterial({ color: '#9a8670', roughness: 0.95 }));
  stumpMesh.geometry.computeVertexNormals();
  stumpMesh.castShadow = stumpMesh.receiveShadow = true;
  group.add(stumpMesh);
  // Shaped like a tree's collider (the trunk plus 0.3), so the rope wraps it at its bark.
  const ropeStump = { x: stumpX, z: stumpZ, r: stumpR + 0.3 };

  return { group, ropeStump };
}
