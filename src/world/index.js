import * as THREE from 'three';
import { riverX, riverDistance, noise2, smoothstep, rockyGround, shapeGround, passX, PASS } from './geography.js';
import { createTerrain } from './terrain.js';
import { createGroundMap, createGrass } from './grass.js';
import { createSky, createClouds } from './sky.js';
import { createRiver } from './water.js';
import { createRocks } from './rocks.js';
import { createPassRocks } from './pass.js';
import { createFlowers } from './flowers.js';
import { createMill } from './mill.js';
import { createFence, fenceLine } from './fence.js';
import { bridgeLayout } from './bridge.js';
import { createTrees } from './trees.js';
import { createBushes } from './bushes.js';
import { createClover } from './clover.js';
import { createBirds } from '../fauna/birds.js';
import { createPollen } from '../fauna/pollen.js';
import { createButterflies } from '../fauna/butterflies.js';
import { createFishJumps } from '../fauna/fish.js';

// The static scenery and the ambient wildlife: everything that is not part of the game rules.
export function createWorld({ renderer, scene, uniforms, sunDir }) {
  const sky = createSky(sunDir, 2000);
  scene.add(sky);

  const millPos = { x: riverX(40) + 15, z: 40 };
  const spawn = { x: riverX(-15) + 14, z: -15 };
  // The big oak up the slope from the mill: level 1's pulley.
  const climbOak = { x: millPos.x + 26, z: millPos.z + 14, scale: 1.0 };
  const treeSpots = [
    { x: spawn.x + 32, z: spawn.z + 22, scale: 1.15 },
    climbOak,
    { x: riverX(-70) - 22, z: -70, scale: 1.1 },
    { x: riverX(25) - 30, z: 25, scale: 0.95 },
    { x: spawn.x + 55, z: spawn.z - 40, scale: 1.05 },
    { x: riverX(105) + 30, z: 105, scale: 1.2 },
  ].filter((t) => riverDistance(t.x, t.z) > 14);
  const nearTree = (x, z, r) => treeSpots.some((t) => Math.hypot(x - t.x, z - t.z) < r);
  // Level 3 crossing: the bridge, the trees to fell and the axe stump stay clear of rocks and bushes.
  const crossing = bridgeLayout();
  const nearCrossing = (x, z) => crossing.blocks(x, z) || [...crossing.trees, crossing.stump].some((t) => Math.hypot(x - t.x, z - t.z) < 3);

  // Each level's flag (center), its arch open towards `from`. The journey heads north (-z).
  const climbDir = { x: (climbOak.x - millPos.x) / Math.hypot(climbOak.x - millPos.x, climbOak.z - millPos.z), z: (climbOak.z - millPos.z) / Math.hypot(climbOak.x - millPos.x, climbOak.z - millPos.z) };
  const flagSpots = [
    // Level 1: on the plateau beyond the big oak up the slope to the right of the mill.
    { center: { x: climbOak.x + climbDir.x * 9, z: climbOak.z + climbDir.z * 9 }, from: climbOak },
    // Level 2: north across the plateau, to its far edge above the river.
    { center: crossing.toWorld(crossing.JETTY_END + 30, 6), from: null },
    // Level 3: down to the river, over the bridge, to the north bank at the foot of the mountains.
    { center: crossing.toWorld(-crossing.JETTY_END - 13, 0), from: crossing.toWorld(-crossing.JETTY_END, 0) },
    // Level 4: the long stony valley north, then the climb to the col between the two great peaks.
    { center: { x: passX(PASS.col), z: PASS.col }, from: { x: passX(PASS.col + 10), z: PASS.col + 10 } },
  ];
  flagSpots[1].from = flagSpots[0].center;
  shapeGround({
    // Big enough for the wagon, drawbar included, and the farmers just behind it.
    // Fades per flag: level 3 is 13 m from the jetty end (short fade keeps the pad off it), level 2 sits at a steep plateau edge (long fade).
    pads: flagSpots.map(({ center }, i) => ({ ...center, r: 4, fade: [12, 20, 8, 12][i] })),
    // Level 1's climb gathers into one short step of 30% just below the oak: too steep to push up,
    // even by four with a sprint, without the rope over the oak as a pulley. Gentle below and above.
    ramps: [{
      from: millPos, to: climbOak, half: 20, fade: 12,
      profile: [[6, 2.5], [14, 3.1], [21, 5.2], [32, 6.7]],
    }],
  });
  // A ranch fence from the river's shallows to the second oak north of the mill: the wagon cannot just
  // follow the river up to the bridge, it has to go round by the hill and the plateau.
  const fenceOak = treeSpots[0];
  const ranchLine = fenceLine({ x: 4.5, z: fenceOak.z }, { x: fenceOak.x - 1.2, z: fenceOak.z });
  const isBlocked = (x, z) => Math.hypot(x - millPos.x, z - millPos.z) < 7.5 || nearTree(x, z, 2.5) || nearCrossing(x, z) || ranchLine.near(x, z, 1.5);

  const parts = {};
  scene.add(parts.terrain = createTerrain());
  scene.add(parts.river = createRiver(uniforms, sunDir));
  const pasture = { x: spawn.x + 25, z: spawn.z + 5, r: 38 };
  const pastureWeight = (x, z) => 1 - smoothstep(pasture.r, pasture.r + 12, Math.hypot(x - pasture.x, z - pasture.z));
  const grassDensity = (x, z) => {
    const sparse = smoothstep(0.05, 0.3, noise2(x * 0.018 + 41.3, z * 0.018 - 7.9));
    const inPasture = pastureWeight(x, z);
    // Outside the pasture: 11% of the grass, down to 3% in the sparse patches.
    return THREE.MathUtils.lerp(0.1125 - 0.0825 * sparse, 1, inPasture) * (1 - rockyGround(x, z));
  };
  const groundMap = createGroundMap((x, z) => Math.hypot(x - millPos.x, z - millPos.z) < 3.6 || nearTree(x, z, 1.2) || crossing.blocks(x, z), grassDensity,
    { floatLinear: renderer.extensions.has('OES_texture_float_linear') });
  scene.add(parts.grassNear = createGrass(groundMap, uniforms, { count: 24000, patchSize: 50, fadeOut: [17, 23] }));
  scene.add(parts.grassFar = createGrass(groundMap, uniforms, { count: 16800, patchSize: 92, fadeIn: [17, 23], fadeOut: [32, 44], seed: 8, widen: 0.06 }));
  // A sixteenth as many flowers outside the pasture.
  const flowers = createFlowers(isBlocked, uniforms, 1820, (x, z) => THREE.MathUtils.lerp(0.0625, 1, pastureWeight(x, z)));
  scene.add(parts.flowers = flowers.group);
  const rocks = createRocks(isBlocked);
  scene.add(rocks.group);
  const passRocks = createPassRocks();
  scene.add(passRocks.group);
  const clouds = createClouds();
  scene.add(clouds);
  const trees = createTrees(treeSpots, uniforms);
  scene.add(trees.group);
  const bushes = createBushes(uniforms, isBlocked, (x, z) => nearTree(x, z, 4) || Math.hypot(x - spawn.x, z - spawn.z) < 7);
  scene.add(bushes.group);
  const clover = createClover(uniforms, isBlocked);
  scene.add(clover.group);
  const fish = createFishJumps();
  scene.add(fish.group);
  scene.add(parts.pollen = createPollen(uniforms));
  const birds = createBirds(scene, spawn);
  const butterflies = createButterflies(uniforms, spawn);
  scene.add(butterflies.group);

  const mill = createMill(millPos.x, millPos.z, Math.atan2(spawn.x - millPos.x, spawn.z - millPos.z));
  scene.add(mill);

  const fence = createFence(ranchLine);
  scene.add(fence.group);
  const staticColliders = [...rocks.colliders, ...passRocks.colliders, ...trees.colliders, ...bushes.colliders, ...mill.userData.colliders, { x: millPos.x, z: millPos.z, r: 3.4 }, ...fence.colliders];

  function update(dt, camera, playerPos) {
    mill.userData.update(dt);
    clouds.userData.update(dt);
    birds.update(dt);
    butterflies.update(dt, playerPos);
    sky.position.copy(camera.position);
    flowers.update(camera.position);
    clover.update(camera.position);
    fish.update(dt, camera.position);
  }

  return { sky, parts, millPos, spawn, treeSpots, climbOak, flagSpots, crossing, isBlocked, pasture, flowers, rocks, passRocks, clouds, trees, bushes, clover, fish, birds, butterflies, mill, fence, staticColliders, update };
}
