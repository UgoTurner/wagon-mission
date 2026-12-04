import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWolves } from '../../src/fauna/wolf.js';
import { MAX_WOLVES } from '../../src/net/protocol.js';
import { createHealth, MAX_HEALTH } from '../../src/game/health.js';
import { createActors } from '../../src/net/actors.js';
import { mulberry32 } from '../../src/world/geography.js';
import { passLane } from '../../src/world/pass.js';

// One farmer standing alone in the stony valley at night.
function setup({ torches = () => [], seed = 1, dayNight = { skyNight: 1 } } = {}) {
  const health = createHealth(), actors = createActors();
  const z = -190;
  health.join('a');
  actors.set('a', { position: new THREE.Vector3(passLane(z), 0, z), getFacing: () => Math.PI });
  const wolves = createWolves({
    scene: new THREE.Scene(), actors, health, fire: { lit: () => torches(actors.get('a').position) },
    levels: { def: { wolves: true }, run: { done: false } }, dayNight, random: mulberry32(seed),
  });
  const firstBite = (seconds) => {
    for (let t = 0; t < seconds; t += 1 / 30) {
      wolves.update(1 / 30, true);
      if (health.get('a') < MAX_HEALTH) return t;
    }
    return null;
  };
  return { wolves, firstBite };
}

test('a farmer alone in the dark is bitten within 20 s; one holding a torch is left alone', () => {
  for (const seed of [1, 2, 3]) {
    const t = setup({ seed }).firstBite(20);
    assert.ok(t !== null, `seed ${seed}: no bite in 20 s`);
    const safe = setup({ seed, torches: (p) => [{ x: p.x, z: p.z, where: 'hand' }] });
    assert.equal(safe.firstBite(60), null, `seed ${seed}: bitten despite the torch`);
    assert.ok(safe.wolves.snapshot().length > 0, 'the pack still prowls');
  }
});

test('a guest hears a lunge when a wolf it shows starts one, and draws at most 8 wolves', () => {
  const { wolves } = setup();
  const heard = [];
  wolves.onLunge((w) => heard.push(w));
  const pack = (state) => Array.from({ length: 10 }, (_, i) => ({ x: i, z: -190, yaw: 0, state }));
  const t = performance.now() / 1000;
  wolves.applySnapshot(pack('prowl'), t - 1);
  wolves.update(1 / 30, false);
  wolves.applySnapshot(pack('lunge'), t - 0.5);
  wolves.update(1 / 30, false);
  wolves.update(1 / 30, false);
  assert.equal(heard.length, MAX_WOLVES);
});

test('a wolf sent away and wanted again keeps working', () => {
  const dayNight = { skyNight: 1 };
  const { wolves } = setup({ dayNight });
  const run = (frames) => { for (let i = 0; i < frames; i++) wolves.update(1 / 30, true); };
  run(90);
  assert.ok(wolves.snapshot().length > 0);
  dayNight.skyNight = 0;
  run(10);
  assert.ok(wolves.snapshot().every((w) => w.state === 'flee'), 'the pack runs off by day');
  dayNight.skyNight = 1;
  run(10);
  assert.ok(wolves.snapshot().every((w) => w.state === 'prowl'), 'back to circling at night');
  assert.ok(wolves.snapshot().every((w) => Number.isFinite(w.x) && Number.isFinite(w.z)));
});
