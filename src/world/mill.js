import * as THREE from 'three';
import { heightAt } from './geography.js';
import { createRoundBale, createPitchfork, createBucket, createStrawLitter } from './farm.js';

function stoneTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#8d8578'; g.fillRect(0, 0, 256, 128);
  const rows = 6;
  for (let r = 0; r < rows; r++) {
    let x = (r % 2) * -16;
    const h = 128 / rows;
    while (x < 256) {
      const w = 24 + Math.random() * 18;
      const l = 55 + Math.random() * 20;
      g.fillStyle = `hsl(${30 + Math.random() * 15}, ${8 + Math.random() * 10}%, ${l}%)`;
      g.beginPath();
      g.roundRect(x + 1.5, r * h + 1.5, w - 3, h - 3, 5);
      g.fill();
      x += w;
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function plankTexture(base) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 8; i++) {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(i * 16, 0, 1.5, 128);
    for (let k = 0; k < 6; k++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},0.06)`;
      g.fillRect(i * 16 + Math.random() * 14, 0, 1, 128);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createMill(x, z, facing) {
  const mill = new THREE.Group();
  let ground = Infinity;
  for (let a = 0; a < 8; a++) ground = Math.min(ground, heightAt(x + Math.cos(a * Math.PI / 4) * 3.5, z + Math.sin(a * Math.PI / 4) * 3.5));
  mill.position.set(x, ground, z);
  mill.rotation.y = facing;

  const shadow = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

  const stoneTex = stoneTexture();
  stoneTex.repeat.set(4, 1);
  const stone = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.95 });
  const plaster = new THREE.MeshStandardMaterial({ color: '#f6eedd', roughness: 0.9 });
  const wood = new THREE.MeshStandardMaterial({ map: plankTexture('#7a4f2c'), roughness: 0.85 });
  const darkWood = new THREE.MeshStandardMaterial({ color: '#5a3820', roughness: 0.85 });
  const roofMat = new THREE.MeshStandardMaterial({ color: '#c8553d', roughness: 0.75, flatShading: true });
  const shutter = new THREE.MeshStandardMaterial({ color: '#5f9fc6', roughness: 0.7 });
  const glass = new THREE.MeshStandardMaterial({ color: '#4d6a80', roughness: 0.12, metalness: 0.15, envMapIntensity: 0.7 });
  const canvasMat = new THREE.MeshStandardMaterial({ color: '#fbf6ea', roughness: 0.95, side: THREE.DoubleSide });

  // Stone plinth reaches below ground to sit cleanly on slopes.
  const base = shadow(new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.5, 3.2, 24), stone));
  base.position.y = -0.8;
  mill.add(base);

  const towerH = 7;
  const tower = shadow(new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.9, towerH, 24), plaster));
  tower.position.y = 0.8 + towerH / 2;
  mill.add(tower);

  const band = shadow(new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.12, 8, 32), darkWood));
  band.rotation.x = Math.PI / 2;
  band.position.y = 4.2;
  mill.add(band);

  const topY = 0.8 + towerH;
  const rim = shadow(new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.35, 0.35, 24), darkWood));
  rim.position.y = topY + 0.1;
  mill.add(rim);

  const roof = shadow(new THREE.Mesh(new THREE.ConeGeometry(2.9, 3.4, 12, 1), roofMat));
  roof.position.y = topY + 0.25 + 1.7;
  mill.add(roof);
  const finial = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), darkWood));
  finial.position.y = topY + 0.25 + 3.45;
  mill.add(finial);

  // Tower wall radius at height y (it tapers from 2.9 at its foot to 2.1 at the top) and its lean.
  const wallR = (y) => 2.9 - 0.8 * (y - 0.8) / towerH;
  const taper = Math.atan2(0.8, towerH);
  // Puts a part of a wall fitting on the curved, tapering wall: x along the wall, y up it, z out of
  // the plaster. Each part sits on the curve where it is, so wide fittings no longer float off it.
  const wallFitting = (angle, y) => {
    const g = new THREE.Group();
    const r = wallR(y);
    g.position.set(Math.sin(angle) * r, y, Math.cos(angle) * r);
    g.rotation.y = angle;
    g.rotateX(-taper);
    mill.add(g);
    g.userData.onWall = (mesh, px, py, pz = 0) => {
      const phi = Math.asin(THREE.MathUtils.clamp(px / r, -1, 1));
      mesh.position.set(r * Math.sin(phi) + Math.sin(phi) * pz, py, r * Math.cos(phi) - r + Math.cos(phi) * pz);
      mesh.rotation.y = phi;
      g.add(mesh);
      return mesh;
    };
    return g;
  };
  const iron = new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.6, metalness: 0.5 });
  const sillStone = new THREE.MeshStandardMaterial({ color: '#cfc6b4', roughness: 0.95 });
  const paintedWood = new THREE.MeshStandardMaterial({ color: '#efe6d2', roughness: 0.7 });

  // Arched door in a stone surround.
  const door = new THREE.Group();
  const doorRect = shadow(new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.7, 0.2), wood));
  doorRect.position.y = 0.85;
  const archGeo = new THREE.CylinderGeometry(0.65, 0.65, 0.2, 16, 1, false, 0, Math.PI);
  archGeo.rotateX(Math.PI / 2);
  archGeo.rotateZ(Math.PI / 2);
  const doorArch = shadow(new THREE.Mesh(archGeo, wood));
  doorArch.position.y = 1.7;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshStandardMaterial({ color: '#d9b64a', metalness: 0.8, roughness: 0.3 }));
  knob.position.set(0.4, 0.9, 0.12);
  door.add(doorRect, doorArch, knob);
  // Long iron hinge straps across the planks.
  for (const hy of [0.45, 1.45]) {
    const strap = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.07, 0.03), iron));
    strap.position.set(-0.22, hy, 0.11);
    door.add(strap);
  }
  door.position.set(0, 0.8, 2.82);
  door.rotation.x = -taper;
  mill.add(door);
  // Dressed stones round the doorway: up both jambs, then round the arch.
  const doorway = wallFitting(0, 0.8);
  const surround = new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.95 });
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const block = shadow(new THREE.Mesh(new THREE.BoxGeometry(k % 2 ? 0.26 : 0.34, 0.4, 0.22), surround));
      doorway.userData.onWall(block, side * (0.8 + (k % 2 ? 0 : 0.04)), 0.2 + k * 0.42, 0.02);
    }
  }
  for (let k = 0; k <= 8; k++) {
    const a = Math.PI * (k / 8);
    const block = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.22, k === 4 ? 0.38 : 0.3, 0.22), surround));
    doorway.userData.onWall(block, Math.cos(a) * 0.8, 1.7 + Math.sin(a) * 0.8, 0.02);
    block.rotateZ(a - Math.PI / 2);
  }

  const step = shadow(new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.3, 0.8), stone));
  step.position.set(0, 0.65, 3.3);
  mill.add(step);

  // Windows: frame, glazing bars, plank shutters, a stone sill and lintel, and a flower box on brackets.
  const flowerMats = ['#e8352b', '#ffd21f', '#f3a6cf', '#ffffff'].map((color) => new THREE.MeshStandardMaterial({ color }));
  const leafMat = new THREE.MeshStandardMaterial({ color: '#4f7f2a', roughness: 0.9 });
  const addWindow = (angle, y) => {
    const w = wallFitting(angle, y);
    const on = w.userData.onWall;
    // The frame stands proud of the wall and sinks into it at the back, so its edges meet the curve;
    // the glass sits back inside it.
    for (const [fw, fh, fx, fy] of [[0.85, 0.1, 0, 0.425], [0.85, 0.1, 0, -0.425], [0.1, 0.75, -0.375, 0], [0.1, 0.75, 0.375, 0]]) {
      on(shadow(new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.16), paintedWood)), fx, fy, 0.02);
    }
    on(new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.76, 0.02), glass), 0, 0, -0.01);
    on(new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.75, 0.04), paintedWood), 0, 0, 0.01);
    on(new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.045, 0.04), paintedWood), 0, 0.05, 0.01);
    on(shadow(new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.1, 0.16), sillStone)), 0, 0.52, 0.03);
    on(shadow(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.09, 0.26), sillStone)), 0, -0.52, 0.08);
    // Open shutters folded back flat against the wall, three planks held by a Z of battens.
    for (const side of [-1, 1]) {
      const sh = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        const plank = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.92, 0.04), shutter));
        plank.position.x = (k - 1) * 0.14;
        sh.add(plank);
      }
      for (const by of [-0.32, 0.32]) {
        const batten = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.07, 0.03), shutter));
        batten.position.set(0, by, 0.03);
        sh.add(batten);
      }
      const brace = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.03), shutter));
      brace.position.z = 0.03;
      brace.rotation.z = side * 0.5;
      sh.add(brace);
      on(sh, side * 0.66, 0, 0.025);
    }
    // Flower box on two iron brackets under the sill; set back far enough that its straight ends still
    // touch the round wall.
    const box = on(shadow(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.2, 0.26), wood)), 0, -0.86, 0.09);
    for (const bx of [-0.32, 0.32]) {
      const bracket = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.3), iron));
      on(bracket, bx, -1.02, 0.07);
      bracket.rotateX(-0.6);
    }
    for (let i = 0; i < 9; i++) {
      const fx = -0.38 + i * 0.095;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), leafMat);
      leaf.position.set(fx, 0.1, (i % 2 ? 0.04 : -0.04));
      box.add(leaf);
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), flowerMats[i % flowerMats.length]);
      f.position.set(fx + 0.03, 0.15 + Math.random() * 0.05, (i % 2 ? -0.03 : 0.05) + Math.random() * 0.03);
      box.add(f);
    }
  };
  addWindow(0, 5.6);
  addWindow(Math.PI * 0.6, 3.2);
  addWindow(-Math.PI * 0.6, 6.4);

  // Sails.
  const hub = new THREE.Group();
  hub.position.set(0, topY + 0.6, 2.6);
  hub.rotation.x = -0.08;
  mill.add(hub);
  const axle = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.4, 12), darkWood));
  axle.rotation.x = Math.PI / 2;
  axle.position.z = -0.4;
  hub.add(axle);
  const cap = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), roofMat));
  cap.position.z = 0.35;
  hub.add(cap);

  const sails = new THREE.Group();
  sails.position.z = 0.2;
  hub.add(sails);
  const sailLen = 6.2;
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i * Math.PI) / 2;
    const beam = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.18, sailLen, 0.14), darkWood));
    beam.position.y = sailLen / 2 + 0.2;
    arm.add(beam);
    const frameW = 1.3;
    for (let k = 0; k < 7; k++) {
      const slat = shadow(new THREE.Mesh(new THREE.BoxGeometry(frameW, 0.06, 0.06), wood));
      slat.position.set(frameW / 2 + 0.05, 1.4 + k * 0.78, 0);
      arm.add(slat);
    }
    const rail = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.07, sailLen - 1.3, 0.07), wood));
    rail.position.set(frameW + 0.05, 1.4 + (sailLen - 1.3) / 2 - 0.05, 0);
    arm.add(rail);
    const cloth = shadow(new THREE.Mesh(new THREE.PlaneGeometry(frameW - 0.1, sailLen - 1.5), canvasMat));
    cloth.position.set(frameW / 2 + 0.05, 1.4 + (sailLen - 1.5) / 2, -0.05);
    cloth.rotation.y = 0.12;
    arm.add(cloth);
    sails.add(arm);
  }

  // Farm corner: stacked round bales, a pitchfork leaning on them, a bucket and loose straw.
  const toWorld = (lx, lz) => [x + lx * Math.cos(facing) + lz * Math.sin(facing), z - lx * Math.sin(facing) + lz * Math.cos(facing)];
  const cornerAngle = 2.4, cornerDist = 5.4;
  const cx = Math.sin(cornerAngle) * cornerDist, cz = Math.cos(cornerAngle) * cornerDist;
  const corner = new THREE.Group();
  const cornerY = heightAt(...toWorld(cx, cz)) - ground;
  corner.position.set(cx, cornerY, cz);
  corner.rotation.y = cornerAngle;
  mill.add(corner);
  const groundCorner = (px, pz) => {
    const lx = cx + px * Math.cos(cornerAngle) + pz * Math.sin(cornerAngle);
    const lz = cz - px * Math.sin(cornerAngle) + pz * Math.cos(cornerAngle);
    return heightAt(...toWorld(lx, lz)) - ground - cornerY;
  };

  const R = 0.62;
  const lift = Math.sqrt((2 * R) ** 2 - 0.66 ** 2);
  for (const [bx, by, spin] of [[-0.66, 0, 0.2], [0.66, 0, -0.5], [0, lift, 1.1]]) {
    const bale = createRoundBale(R, 1.15);
    bale.rotation.set(Math.PI / 2, spin, 0, 'XYZ');
    bale.position.set(bx, (groundCorner(bx, -0.45) + groundCorner(bx, 0.45) + groundCorner(bx, 0)) / 3 + R - 0.07 + by, 0);
    corner.add(bale);
  }
  const fork = createPitchfork();
  fork.position.set(1.5, groundCorner(1.5, 0.35) - 0.02, 0.35);
  fork.rotation.set(0.08, -0.3, 0.38);
  corner.add(fork);
  const bucket = createBucket();
  bucket.position.set(-1.55, groundCorner(-1.55, 0.95), 0.95);
  bucket.rotation.y = 0.7;
  corner.add(bucket);
  corner.add(createStrawLitter(220, 2.6, groundCorner));

  const cornerToWorld = (px, pz) => toWorld(
    cx + px * Math.cos(cornerAngle) + pz * Math.sin(cornerAngle),
    cz - px * Math.sin(cornerAngle) + pz * Math.cos(cornerAngle)
  );

  // Hay wagon start: parked beside the bales. The wagon itself is a free physics object (see wagon.js).
  const cartX = -4.3, cartZ = 0.9, cartYaw = 0.55;
  const [wx0, wz0] = cornerToWorld(cartX, cartZ);
  mill.userData.cartStart = { x: wx0, z: wz0, yaw: facing + cornerAngle + cartYaw };

  mill.userData.colliders = [{ x: cornerToWorld(0, 0)[0], z: cornerToWorld(0, 0)[1], r: 1.7 }];
  // Player start: a few steps in front of the farm corner, looking at the bales and the wagon.
  const [sx, sz] = cornerToWorld(-1.6, 6.0);
  const [lx2, lz2] = cornerToWorld(-1.6, 0);
  mill.userData.playerStart = { x: sx, z: sz, lookX: lx2, lookZ: lz2 };
  // A coil of rope lying in the grass beside the bales.
  const [rx, rz] = cornerToWorld(2.1, 1.6);
  mill.userData.ropeStart = { x: rx, z: rz };
  // A wooden wheel chock next to the rope.
  const [kx, kz] = cornerToWorld(2.8, 2.4);
  mill.userData.chockStart = { x: kx, z: kz };

  mill.userData.update = (dt) => { sails.rotation.z -= dt * 0.6; };
  return mill;
}
