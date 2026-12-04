import * as THREE from 'three';
import { heightAt, riverDistance, rand, mulberry32, RIVER_HALF_WIDTH } from '../world/geography.js';
import { SNOISE } from '../core/glsl.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Small parts sharing a material are baked into one geometry: each is a draw call per cow otherwise.
// parts: [geometry, [x, y, z], [rx, ry, rz]?, [sx, sy, sz]?]
const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), ee = new THREE.Euler(), vv = new THREE.Vector3(), ss = new THREE.Vector3();
function baked(parts) {
  return mergeGeometries(parts.map(([g, p, r = [0, 0, 0], sc = [1, 1, 1]]) => g.applyMatrix4(m4.compose(vv.set(...p), qq.setFromEuler(ee.set(...r)), ss.set(...sc)))));
}
// Cloven hoof, the same for every leg (y relative to the knee is set per leg): two toes split down the
// front with a groove between them, and the dew claws behind, above the heel.
let hoofGeo = null;
function cloven(lowerLen) {
  return hoofGeo ??= baked([
    ...[-1, 1].flatMap((t) => [
      [new THREE.CylinderGeometry(0.075, 0.09, 0.1, 12, 1, false, t > 0 ? 0 : Math.PI, Math.PI), [t * 0.007, -lowerLen - 0.03, 0], [0, Math.PI / 2, 0]],
      [new THREE.SphereGeometry(0.016, 8, 6), [t * 0.03, -lowerLen + 0.025, -0.072], [0, 0, 0], [0.8, 1.1, 0.7]],
    ]),
    // Fills the split so the open halves cannot be seen into.
    [new THREE.BoxGeometry(0.014, 0.1, 0.17), [0, -lowerLen - 0.03, 0]],
  ]);
}
const lathe = (pts, segs) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segs);

// Spots are 3D noise evaluated in the cow's rest-pose space: continuous across body parts
// and they don't swim when legs or neck move.
function hideMaterial(rest, breed, seed) {
  const mat = new THREE.MeshStandardMaterial({ color: '#f1ece3', roughness: 0.92 });
  const uniforms = {
    uRest: { value: rest },
    uSpot: { value: new THREE.Color(breed.spot) },
    uSeed: { value: seed },
    uCoverage: { value: breed.coverage },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'uniform mat4 uRest;\nvarying vec3 vCowPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvCowPos = (uRest * vec4(position, 1.0)).xyz;'
    );
    shader.fragmentShader = 'uniform vec3 uSpot;\nuniform float uSeed, uCoverage;\nvarying vec3 vCowPos;\n' + SNOISE +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 p = vCowPos * vec3(1.0, 1.15, 0.85) + vec3(uSeed, uSeed * 0.37, uSeed * 1.7);
          vec3 warp = vec3(snoise(p * 1.7), snoise(p * 1.7 + 17.0), snoise(p * 1.7 + 31.0)) * 0.22;
          float n = snoise((p + warp) * 1.15) * 0.75 + snoise((p + warp) * 3.4) * 0.2 + snoise(p * 9.0) * 0.05;
          // Belly, udder area and lower legs stay white, like real Holsteins/Montbeliardes.
          float white = smoothstep(0.78, 0.55, vCowPos.y) * 0.9;
          float th = 0.05 - uCoverage + white;
          float aa = fwidth(n) * 1.5 + 0.004;
          float spot = smoothstep(th - aa, th + aa, n);
          vec3 col = mix(diffuseColor.rgb, uSpot, spot);
          col *= 0.95 + 0.05 * snoise(vCowPos * 40.0);
          diffuseColor.rgb = col;
        }`
      );
  };
  return mat;
}

// One deformed capsule keeps the hide texture seamless: flat back, deep belly, square rump.
function torsoGeometry() {
  const half = 0.55, r = 0.48;
  const geo = new THREE.CapsuleGeometry(r, half * 2, 12, 28);
  geo.rotateX(Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (Math.abs(z) > half) z = Math.sign(z) * (half + (Math.abs(z) - half) * (z < 0 ? 0.8 : 0.9));
    const t = z / (half + r);
    if (y > 0) y *= 0.9 + 0.06 * Math.max(0, -t);
    else y *= 1.0 + 0.14 * (1 - t * t);
    x *= 0.92 + 0.08 * Math.exp(-((t + 0.6) ** 2) * 12) + 0.05 * (1 - t * t);
    p.setXYZ(i, x, y + 0.04, z);
  }
  geo.computeVertexNormals();
  return geo;
}

const BREEDS = [
  { spot: '#1b1918', nose: '#e7a1a0', coverage: 0.1 },
  { spot: '#1b1918', nose: '#d99493', coverage: -0.05 },
  { spot: '#8a4523', nose: '#e8b0a6', coverage: 0.2 },
  { spot: '#6e3a1c', nose: '#efb9ad', coverage: 0.1 },
];

const STATE = { GRAZE: 0, WALK: 1, IDLE: 2 };
const LEG_SEGS = 18;
const TAIL_SWING = [0.12, 0.75, 0.9];
// Collision probes: [distance ahead, radius] for the body centre and the head.
const PROBES = [[0, 0.75], [0.85, 0.45]];

export class Cow {
  constructor(x, z, { scale = 1, isBlocked, pasture, obstacles = [] }) {
    this.isBlocked = isBlocked;
    // Lists of colliders, read live: the bridge adds and removes some after the herd exists.
    this.obstacles = obstacles;
    this.pasture = pasture;
    this.root = new THREE.Group();
    this.root.position.set(x, heightAt(x, z), z);
    this.root.scale.setScalar(scale);
    this.heading = rand() * Math.PI * 2;
    this.scale = scale;
    this.speed = 0;
    this.walkBlend = 0;
    this.phase = 0;
    this.time = rand() * 100;
    this.state = STATE.GRAZE;
    this.stateTime = 2 + rand() * 6;
    this.target = new THREE.Vector2(x, z);
    this.neckPitch = 0;
    this.neckYaw = 0;
    this.chew = 0;
    this.blinkTimer = 2 + rand() * 4;
    this.earTimer = rand() * 3;
    this.swishTimer = rand() * 4;
    this.swish = 0;
    this.lookYaw = 0;
    this.build(BREEDS[Math.floor(rand() * BREEDS.length)]);
  }

  build(breed) {
    // Placeholder; replaced per mesh once the rest pose is known.
    const hide = new THREE.MeshStandardMaterial();
    const white = new THREE.MeshStandardMaterial({ color: '#ebe5da', roughness: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: breed.spot, roughness: 0.85 });
    const pink = new THREE.MeshStandardMaterial({ color: breed.nose, roughness: 0.6 });
    // A cow's muzzle is always a little wet.
    const wetPink = new THREE.MeshStandardMaterial({ color: breed.nose, roughness: 0.28 });
    const leather = new THREE.MeshStandardMaterial({ color: '#5a3a22', roughness: 0.75 });
    const bronze = new THREE.MeshStandardMaterial({ color: '#b8862b', metalness: 0.85, roughness: 0.35 });
    const tagMat = new THREE.MeshStandardMaterial({ color: '#f2c81e', roughness: 0.5 });
    // Cosmetic choices from their own seed: the shared rand() also lays out the world, and an extra
    // draw here would shift everything after it.
    const looks = mulberry32(Math.floor(this.root.position.x * 73 + this.root.position.z * 151));
    const hoofMat = new THREE.MeshStandardMaterial({ color: '#3a302a', roughness: 0.7 });
    const hornMat = new THREE.MeshStandardMaterial({ color: '#efe3c4', roughness: 0.5 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#0d0a08', roughness: 0.15 });
    const shineMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const mk = (geo, mat, parent) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      parent.add(m);
      return m;
    };

    this.body = new THREE.Group();
    this.body.position.y = 1.08;
    this.root.add(this.body);

    this.torso = mk(torsoGeometry(), hide, this.body);

    const udder = mk(new THREE.SphereGeometry(0.17, 14, 10), pink, this.body);
    udder.position.set(0, -0.42, -0.45);
    udder.scale.set(1.1, 0.8, 1.1);
    for (const [tx, tz] of [[-0.07, -0.05], [0.07, -0.05], [-0.07, 0.07], [0.07, 0.07]]) {
      const teat = mk(new THREE.CylinderGeometry(0.022, 0.018, 0.09, 6), pink, this.body);
      teat.position.set(tx, -0.56, -0.45 + tz);
    }

    // Neck -> head chain; neck pivot sits at the shoulders.
    this.neck = new THREE.Group();
    this.neck.position.set(0, 0.18, 0.78);
    this.body.add(this.neck);
    const neckTilt = new THREE.Group();
    neckTilt.rotation.x = -0.35;
    this.neck.add(neckTilt);
    const neckGeo = new THREE.CapsuleGeometry(0.25, 0.28, 6, 14);
    neckGeo.rotateX(Math.PI / 2);
    const neckMesh = mk(neckGeo, hide, neckTilt);
    neckMesh.position.z = 0.24;
    neckMesh.scale.set(0.9, 1.15, 1);
    const dewlap = mk(new THREE.SphereGeometry(0.18, 12, 10), white, neckTilt);
    dewlap.position.set(0, -0.2, 0.28);
    dewlap.scale.set(0.6, 1, 1.4);
    // Most wear a leather collar with a bronze bell, like the Montbéliardes in the Jura.
    if (looks() < 0.7) {
      const CZ = 0.3;
      mk(baked([
        [new THREE.TorusGeometry(0.245, 0.022, 8, 30), [0, 0, CZ], [0, 0, 0], [0.93, 1.17, 1.3]],
        [new THREE.BoxGeometry(0.05, 0.16, 0.03), [0, -0.36, CZ + 0.04]],
        [new THREE.SphereGeometry(0.018, 8, 6), [0, -0.565, CZ + 0.06]],
      ]), leather, neckTilt);
      mk(baked([
        [new THREE.BoxGeometry(0.06, 0.05, 0.05), [0, 0.29, CZ]],
        [lathe([[0, 0.12], [0.035, 0.12], [0.05, 0.1], [0.058, 0.04], [0.075, 0], [0.07, -0.006], [0, -0.006]], 16), [0, -0.56, CZ + 0.06]],
      ]), bronze, neckTilt);
    }

    this.head = new THREE.Group();
    this.head.position.set(0, 0.02, 0.63);
    this.head.rotation.x = 0.6;
    neckTilt.add(this.head);

    const skull = mk(new THREE.SphereGeometry(0.25, 18, 14), hide, this.head);
    skull.scale.set(1, 1.05, 1.35);
    const blaze = mk(new THREE.SphereGeometry(0.2, 14, 10), white, this.head);
    blaze.position.set(0, 0.04, 0.1);
    blaze.scale.set(0.72, 1.1, 1.15);

    this.jaw = new THREE.Group();
    this.jaw.position.set(0, -0.06, 0.22);
    this.head.add(this.jaw);
    const muzzle = mk(new THREE.SphereGeometry(0.2, 16, 12), wetPink, this.jaw);
    muzzle.position.set(0, -0.04, 0.16);
    muzzle.scale.set(1.05, 0.8, 0.85);
    for (const s of [-1, 1]) {
      const nostril = mk(new THREE.SphereGeometry(0.035, 8, 6), hoofMat, this.jaw);
      nostril.position.set(s * 0.075, -0.0, 0.32);
      nostril.scale.set(1, 0.6, 0.5);
    }

    this.eyes = [];
    this.ears = [];
    for (const s of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(s * 0.2, 0.08, 0.12);
      this.head.add(eye);
      const ball = mk(new THREE.SphereGeometry(0.055, 12, 10), eyeMat, eye);
      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), shineMat);
      shine.position.set(s * 0.025, 0.025, 0.035);
      ball.add(shine);
      // Heavy upper lid in the hide's colours: a sleepy, gentle look.
      const lid = mk(new THREE.SphereGeometry(0.059, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.32), dark, eye);
      lid.rotation.x = 0.5;
      this.eyes.push(eye);

      const earPivot = new THREE.Group();
      earPivot.position.set(s * 0.22, 0.14, -0.08);
      earPivot.rotation.z = s * -0.25;
      this.head.add(earPivot);
      const ear = mk(new THREE.SphereGeometry(0.12, 12, 8), dark, earPivot);
      ear.scale.set(1.3, 0.45, 0.7);
      ear.position.x = s * 0.13;
      const inner = mk(new THREE.SphereGeometry(0.09, 10, 8), pink, earPivot);
      inner.scale.set(1.3, 0.3, 0.55);
      inner.position.set(s * 0.14, 0.012, 0.02);
      this.ears.push({ pivot: earPivot, side: s, flick: 0 });
      // The yellow ear tags every farm cow carries.
      if (s > 0 || looks() < 0.5) {
        mk(baked([
          [new THREE.BoxGeometry(0.055, 0.065, 0.01), [s * 0.17, -0.055, 0.05], [0.1, 0, s * 0.15]],
          [new THREE.CylinderGeometry(0.012, 0.012, 0.03, 8), [s * 0.17, -0.02, 0.05]],
        ]), tagMat, earPivot);
      }

      const horn = mk(new THREE.TorusGeometry(0.1, 0.028, 8, 12, Math.PI * 0.55), hornMat, this.head);
      horn.position.set(s * 0.12, 0.22, -0.1);
      horn.rotation.set(0, s > 0 ? 0 : Math.PI, 0.1);
    }
    const tuft = mk(new THREE.SphereGeometry(0.075, 10, 8), white, this.head);
    tuft.position.set(0, 0.25, -0.02);
    tuft.scale.set(1.3, 0.6, 1);

    // Legs: hip/shoulder pivot -> knee pivot -> hoof.
    this.legs = [];
    const legDefs = [
      { x: -0.26, z: 0.62, front: true, phase: 0.25 },
      { x: 0.26, z: 0.62, front: true, phase: 0.75 },
      { x: -0.26, z: -0.62, front: false, phase: 0.0 },
      { x: 0.26, z: -0.62, front: false, phase: 0.5 },
    ];
    for (const d of legDefs) {
      const hip = new THREE.Group();
      hip.position.set(d.x, -0.2, d.z);
      this.body.add(hip);
      const upperLen = 0.45, lowerLen = 0.38;
      const upperGeo = new THREE.CylinderGeometry(d.front ? 0.15 : 0.18, 0.086, upperLen, LEG_SEGS);
      upperGeo.translate(0, -upperLen / 2, 0);
      mk(upperGeo, hide, hip);
      const knee = new THREE.Group();
      knee.position.y = -upperLen;
      hip.add(knee);
      // The knee bulge is turned with the legs' own facets (LEG_SEGS, same angles as a cylinder): a
      // sphere's facets crossed the cylinders' and the seam showed as a sawtooth ring.
      const kneeCap = mk(lathe([[0.08, -0.07], [0.092, -0.035], [0.1, 0], [0.098, 0.035], [0.088, 0.07]], LEG_SEGS), hide, knee);
      kneeCap.scale.set(1, 1.1, 1);
      const lowerGeo = new THREE.CylinderGeometry(0.08, 0.072, lowerLen, LEG_SEGS);
      lowerGeo.translate(0, -lowerLen / 2, 0);
      mk(lowerGeo, hide, knee);
      mk(cloven(lowerLen), hoofMat, knee);
      this.legs.push({ hip, knee, ...d });
    }

    // Tail: three segments hanging from the rump, plus a tuft.
    this.tail = [];
    let parent = this.body;
    // Rooted under a tailhead bump on top of the rump, tilted back enough to clear the rump below.
    const tailRoot = new THREE.Group();
    tailRoot.position.set(0, 0.38, -0.83);
    tailRoot.rotation.x = 0.55;
    parent.add(tailRoot);
    const tailHead = mk(new THREE.SphereGeometry(0.07, 12, 8), hide, this.body);
    tailHead.position.set(0, 0.38, -0.79);
    tailHead.scale.set(0.9, 0.75, 1.3);
    parent = tailRoot;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      if (i > 0) seg.position.y = -0.26;
      parent.add(seg);
      const rTop = 0.03 - i * 0.006;
      const g = new THREE.CylinderGeometry(rTop, 0.026 - i * 0.006, 0.27, 8);
      g.translate(0, -0.13, 0);
      // A ball at each joint keeps the tail closed when the segments bend apart.
      const mat = i === 0 ? hide : white;
      mk(i > 0 ? baked([[g, [0, 0, 0]], [new THREE.SphereGeometry(rTop, 8, 6), [0, 0, 0]]]) : g, mat, seg);
      this.tail.push(seg);
      parent = seg;
    }
    const tailTuft = mk(new THREE.SphereGeometry(0.06, 8, 6), dark, parent);
    tailTuft.position.y = -0.3;
    tailTuft.scale.set(0.9, 1.8, 0.9);

    this.root.updateMatrixWorld(true);
    const toCow = this.root.matrixWorld.clone().invert();
    const seed = rand() * 100;
    this.root.traverse((m) => {
      if (m.material === hide) m.material = hideMaterial(toCow.clone().multiply(m.matrixWorld), breed, seed);
    });
  }

  pickTarget() {
    for (let k = 0; k < 20; k++) {
      const a = rand() * Math.PI * 2, r = 6 + rand() * 20;
      const x = this.root.position.x + Math.cos(a) * r;
      const z = this.root.position.z + Math.sin(a) * r;
      if (Math.hypot(x - this.pasture.x, z - this.pasture.z) > this.pasture.r) continue;
      if (riverDistance(x, z) < RIVER_HALF_WIDTH + 4 || this.isBlocked(x, z)) continue;
      this.target.set(x, z);
      return true;
    }
    return false;
  }

  detour(pos, target) {
    const dx = target.x - pos.x, dz = target.y - pos.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) return null;
    const ux = dx / len, uz = dz / len;
    let best = null, bestT = Infinity;
    const minX = Math.min(pos.x, target.x), maxX = Math.max(pos.x, target.x);
    const minZ = Math.min(pos.z, target.y), maxZ = Math.max(pos.z, target.y);
    for (const list of this.obstacles) for (const o of list) {
      const clearance = o.r + 1.6 * this.scale;
      // Called every frame while walking: obstacles outside the path's box cannot block it.
      if (o.x < minX - clearance || o.x > maxX + clearance || o.z < minZ - clearance || o.z > maxZ + clearance) continue;
      const t = THREE.MathUtils.clamp((o.x - pos.x) * ux + (o.z - pos.z) * uz, 0, len);
      const cx = pos.x + ux * t - o.x, cz = pos.z + uz * t - o.z;
      if (Math.hypot(cx, cz) < clearance && t < bestT) { best = o; bestT = t; }
    }
    if (!best) return null;
    // Go around on the side where the obstacle centre is not, i.e. the shorter way round.
    const px = -uz, pz = ux;
    const side = Math.sign((best.x - pos.x) * px + (best.z - pos.z) * pz) || 1;
    const r = best.r + 2.4 * this.scale;
    return new THREE.Vector2(best.x - px * side * r, best.z - pz * side * r);
  }

  setState(s) {
    this.state = s;
    if (s === STATE.GRAZE) this.stateTime = 5 + rand() * 10;
    else if (s === STATE.IDLE) this.stateTime = 3 + rand() * 5;
    else if (s === STATE.WALK) {
      this.waypoint = null;
      if (!this.pickTarget()) this.setState(STATE.IDLE);
    }
  }

  update(dt, playerPos, cows) {
    this.time += dt;
    const pos = this.root.position;
    const toPlayerX = playerPos.x - pos.x, toPlayerZ = playerPos.z - pos.z;
    const playerDist = Math.hypot(toPlayerX, toPlayerZ);
    const curious = playerDist < 7;

    // Behaviour state machine.
    this.stateTime -= dt;
    if (this.state === STATE.WALK) {
      const dist = Math.hypot(this.target.x - pos.x, this.target.y - pos.z);
      if (dist < 1 || curious) {
        this.waypoint = null;
        this.setState(curious ? STATE.IDLE : (rand() < 0.65 ? STATE.GRAZE : STATE.IDLE));
      } else {
        // Detour via a waypoint beside any obstacle (trunk, mill, big rock) blocking the straight path.
        if (this.waypoint && Math.hypot(this.waypoint.x - pos.x, this.waypoint.y - pos.z) < 1.2) this.waypoint = null;
        if (!this.waypoint) this.waypoint = this.detour(pos, this.target);
        const aim = this.waypoint ?? this.target;
        const dx = aim.x - pos.x, dz = aim.y - pos.z;
        const want = Math.atan2(dx, dz);
        let diff = want - this.heading;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        this.heading += THREE.MathUtils.clamp(diff, -0.8 * dt, 0.8 * dt);
        const targetSpeed = Math.abs(diff) > 1.2 ? 0.3 : 0.85;
        this.speed = THREE.MathUtils.damp(this.speed, targetSpeed, 2, dt);
      }
    } else {
      this.speed = THREE.MathUtils.damp(this.speed, 0, 3, dt);
      if (this.stateTime <= 0 && !curious) this.setState(rand() < 0.6 ? STATE.WALK : (this.state === STATE.GRAZE ? STATE.IDLE : STATE.GRAZE));
      if (curious && this.state === STATE.GRAZE && rand() < dt * 0.8) this.setState(STATE.IDLE);
    }

    const fwdX = Math.sin(this.heading), fwdZ = Math.cos(this.heading);
    pos.x += fwdX * this.speed * this.scale * dt;
    pos.z += fwdZ * this.speed * this.scale * dt;

    // Personal space with other cows.
    for (const o of cows) {
      if (o === this) continue;
      const dx = pos.x - o.root.position.x, dz = pos.z - o.root.position.z;
      const d = Math.hypot(dx, dz), min = 1.6 * (this.scale + o.scale);
      if (d < min && d > 0.001) {
        pos.x += (dx / d) * (min - d) * 0.5 * dt * 4;
        pos.z += (dz / d) * (min - d) * 0.5 * dt * 4;
      }
    }

    // Hard collision: keep both the body centre and the head out of obstacles.
    // Every rock, tree, bush and fence post, for each cow every frame: skip the far ones cheaply.
    const near = 1.5 * this.scale;
    for (const list of this.obstacles) for (const o of list) {
      if (Math.abs(pos.x - o.x) > o.r + near || Math.abs(pos.z - o.z) > o.r + near) continue;
      for (const [reach, radius] of PROBES) {
        const px = pos.x + fwdX * reach * this.scale, pz = pos.z + fwdZ * reach * this.scale;
        const ox = px - o.x, oz = pz - o.z;
        const od = Math.hypot(ox, oz), min = o.r + radius * this.scale;
        if (od < min && od > 0.001) {
          pos.x += (ox / od) * (min - od);
          pos.z += (oz / od) * (min - od);
        }
      }
    }

    // Follow the terrain slope.
    const half = 0.9 * this.scale;
    const hf = heightAt(pos.x + fwdX * half, pos.z + fwdZ * half);
    const hb = heightAt(pos.x - fwdX * half, pos.z - fwdZ * half);
    pos.y = (hf + hb) / 2;
    this.root.rotation.y = this.heading;
    const pitch = -Math.atan2(hf - hb, half * 2);
    this.body.rotation.x = THREE.MathUtils.damp(this.body.rotation.x, pitch, 5, dt);

    // Gait.
    this.walkBlend = THREE.MathUtils.damp(this.walkBlend, this.speed > 0.05 ? 1 : 0, 4, dt);
    this.phase += (this.speed / 1.1) * dt;
    const amp = Math.min(1, this.speed / 0.6) * this.walkBlend;
    for (const leg of this.legs) {
      const p = (this.phase + leg.phase) * Math.PI * 2;
      leg.hip.rotation.x = -Math.sin(p) * 0.38 * amp;
      const lift = Math.max(0, Math.cos(p));
      leg.knee.rotation.x = (leg.front ? 1 : 0.8) * lift * lift * 0.9 * amp;
    }
    const step = Math.sin(this.phase * Math.PI * 4);
    this.body.position.y = 1.08 + step * 0.02 * amp + Math.sin(this.time * 1.4) * 0.004;
    this.body.rotation.z = Math.sin(this.phase * Math.PI * 2) * 0.03 * amp;
    this.torso.scale.x = 1 + Math.sin(this.time * 1.4) * 0.01;

    // Head and neck.
    let wantPitch = 0, wantYaw = 0;
    if (this.state === STATE.GRAZE) {
      // Head right down in the grass (the neck is short, it has to bend further).
      wantPitch = 1.45 + Math.sin(this.time * 0.7) * 0.06;
      wantYaw = Math.sin(this.time * 0.35) * 0.25;
    } else if (this.state === STATE.WALK) {
      wantPitch = 0.25 + step * 0.04;
      wantYaw = 0;
    } else {
      wantPitch = 0.05;
      if (curious) {
        const local = Math.atan2(toPlayerX, toPlayerZ) - this.heading;
        wantYaw = THREE.MathUtils.clamp(Math.atan2(Math.sin(local), Math.cos(local)), -0.9, 0.9);
        wantPitch = -0.05;
      } else {
        if (rand() < dt * 0.4) this.lookYaw = (rand() - 0.5) * 1.4;
        wantYaw = this.lookYaw;
      }
    }
    this.neckPitch = THREE.MathUtils.damp(this.neckPitch, wantPitch, 1.8, dt);
    this.neckYaw = THREE.MathUtils.damp(this.neckYaw, wantYaw, 2, dt);
    this.neck.rotation.set(this.neckPitch, this.neckYaw, 0, 'YXZ');
    this.head.rotation.x = 0.6 + this.neckPitch * 0.25;

    // Chewing (grass or cud).
    const chewing = this.state !== STATE.WALK;
    this.chew = THREE.MathUtils.damp(this.chew, chewing ? 1 : 0, 3, dt);
    this.jaw.rotation.set(Math.max(0, Math.sin(this.time * 6)) * 0.08 * this.chew, Math.sin(this.time * 6) * 0.06 * this.chew, 0);

    // Blink.
    this.blinkTimer -= dt;
    const blink = this.blinkTimer < 0.12 ? 0.1 : 1;
    if (this.blinkTimer < 0) this.blinkTimer = 2 + rand() * 5;
    for (const e of this.eyes) e.scale.y = blink;

    // Ear flicks.
    this.earTimer -= dt;
    if (this.earTimer < 0) {
      this.ears[Math.floor(rand() * 2)].flick = 1;
      this.earTimer = 1 + rand() * 4;
    }
    for (const ear of this.ears) {
      ear.flick = Math.max(0, ear.flick - dt * 3);
      const f = Math.sin(ear.flick * Math.PI * 3) * ear.flick;
      ear.pivot.rotation.set(f * 0.6, ear.side * 0.2 * Math.sin(this.time * 0.5), ear.side * (-0.25 + f * 0.5));
    }

    // Tail swish against imaginary flies.
    this.swishTimer -= dt;
    if (this.swishTimer < 0) {
      this.swish = 1;
      this.swishTimer = 2 + rand() * 6;
    }
    this.swish = Math.max(0, this.swish - dt * 0.7);
    const sw = Math.sin(this.time * 7) * this.swish * 0.45 + Math.sin(this.time * 1.3) * 0.08;
    this.tail.forEach((seg, i) => {
      // The root barely swings: the rump is round and would swallow it; the lower tail does the flicking.
      seg.rotation.z = sw * TAIL_SWING[i] + Math.sin(this.time * 7 - i) * this.swish * 0.1 * (i > 0);
      seg.rotation.x = 0.05 * i + amp * 0.1;
    });
  }
}

// The herd stays inside its pasture (center + radius r), where the grass is kept dense.
export function createHerd(count, isBlocked, center, obstacles = []) {
  const cows = [];
  for (let i = 0; i < count; i++) {
    let x, z;
    for (let k = 0; k < 50; k++) {
      x = center.x + (rand() - 0.5) * 60;
      z = center.z + (rand() - 0.5) * 60;
      if (riverDistance(x, z) > RIVER_HALF_WIDTH + 5 && !isBlocked(x, z)) break;
    }
    const calf = i >= count - 2;
    cows.push(new Cow(x, z, { scale: calf ? 0.6 : 0.95 + rand() * 0.12, isBlocked, pasture: center, obstacles }));
  }
  return cows;
}
