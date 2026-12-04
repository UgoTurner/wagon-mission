import * as THREE from 'three';
import { groundHeight, inPlay, gloomAt, riverDistance, RIVER_HALF_WIDTH } from '../world/geography.js';
import { BITE } from '../game/health.js';
import { FLEE_TIME, SCARE, wantedPack, scared, pickTarget, canBite } from '../game/pack.js';
import { createBuffer, lerpAngle } from '../net/interp.js';
import { MAX_WOLVES } from '../net/protocol.js';
import { createWolfModel, wolfMaterials } from './wolfModel.js';

const SPEED = { prowl: 3, lunge: 7, flee: 8 };
// Catching up with a walking farmer needs more than the prowling pace.
const CATCH_UP = 5.5;
const RING = [9, 14];
const SPAWN = [25, 35];
const SPAWN_EVERY = 1.2;
// Pause between two lunges of the pack, and how close a wolf has to be to be the one sent.
const LUNGE_PAUSE = [2.5, 5];
const LUNGE_FROM = 18;
// Time a wolf circles (after arriving or coming back) before it may be the one sent.
const PROWL_FIRST = 6;
const LUNGE_GIVE_UP = 4;
// A wolf no longer wanted runs off and is gone once this far from everyone (or after LEAVE_TIME).
const GONE_AT = 40;
const LEAVE_TIME = 15;
const now = () => performance.now() / 1000;

// Soft round dot, built in code so the module loads without a canvas.
function eyeTexture() {
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
      const a = Math.max(0, 1 - d) ** 1.6;
      data.set([255, 255, 255, Math.round(a * 255)], (y * n + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.needsUpdate = true;
  return tex;
}

// Level 4's wolf pack. The host runs it (`update(dt, true)`) and sends snapshot(); a guest plays the
// host's snapshots back. dayNight.skyNight is the sky's own darkness; gloom is added here from where
// the farmers stand. onLunge(fn) is called with { x, z } each time a wolf lunges, here or on the host.
export function createWolves({ scene, actors, health, fire, levels, dayNight, colliders = [], random = Math.random }) {
  const mats = wolfMaterials();
  const eyeGlow = new THREE.SpriteMaterial({ map: eyeTexture(), color: '#ff2414', blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, transparent: true });
  const group = new THREE.Group();
  scene.add(group);
  const models = [];
  const wolves = [];
  const lungeListeners = [];
  const buffer = createBuffer();
  let clock = 0, spawnIn = 0, lungeIn = LUNGE_PAUSE[0];
  let shownStates = [];
  let shown = [];

  const between = ([a, b]) => a + random() * (b - a);
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const lunged = (w) => lungeListeners.forEach((fn) => fn({ x: w.x, z: w.z }));
  const walkable = (x, z) => inPlay(x, z) && riverDistance(x, z) > RIVER_HALF_WIDTH + 1;
  const blocked = (x, z, pad) => colliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + pad);

  function alivePlayers() {
    const out = [];
    for (const id of health.ids()) {
      const a = actors.get(id);
      if (a && health.alive(id)) out.push({ id, x: a.position.x, z: a.position.z, alive: true, facing: a.getFacing?.() ?? 0 });
    }
    return out;
  }

  const nearest = (w, players) => players.reduce((best, p) => (!best || flat(w, p) < flat(w, best) ? p : best), null);

  // Out of sight: 25-35 m from everyone, and not ahead of the nearest farmer while other spots remain.
  function findSpawn(players) {
    for (let i = 0; i < 60; i++) {
      const p = players[Math.floor(random() * players.length)];
      const a = random() * Math.PI * 2, r = between(SPAWN);
      const spot = { x: p.x + Math.sin(a) * r, z: p.z + Math.cos(a) * r };
      const n = nearest(spot, players), d = flat(spot, n);
      if (d < SPAWN[0] || d > SPAWN[1] || !walkable(spot.x, spot.z) || blocked(spot.x, spot.z, 0.5)) continue;
      const ahead = (Math.sin(n.facing) * (spot.x - n.x) + Math.cos(n.facing) * (spot.z - n.z)) / d > 0.5;
      if (ahead && i < 40) continue;
      return spot;
    }
    return null;
  }

  // Heads for (gx, gz), steering around boulders and trees and never into the river or out of play.
  function move(w, gx, gz, speed, dt) {
    const dx = gx - w.x, dz = gz - w.z, d = Math.hypot(dx, dz);
    if (d < 0.1) { w.speed = 0; return; }
    let ux = dx / d, uz = dz / d;
    for (const c of colliders) {
      const ox = w.x - c.x, oz = w.z - c.z, od = Math.hypot(ox, oz), reach = c.r + 1.2;
      if (od >= reach || od < 1e-3) continue;
      const k = ((reach - od) / reach) * 1.5;
      ux += (ox / od) * k;
      uz += (oz / od) * k;
    }
    const ul = Math.hypot(ux, uz) || 1;
    ux /= ul; uz /= ul;
    const step = Math.min(d, speed * dt);
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) {
      const c = Math.cos(turn), s = Math.sin(turn);
      const vx = ux * c + uz * s, vz = -ux * s + uz * c;
      const nx = w.x + vx * step, nz = w.z + vz * step;
      if (!walkable(nx, nz)) continue;
      w.x = nx; w.z = nz;
      w.yaw = lerpAngle(w.yaw, Math.atan2(vx, vz), Math.min(1, dt * 8));
      break;
    }
    // Slide out of anything it still ended up in.
    for (const c of colliders) {
      const ox = w.x - c.x, oz = w.z - c.z, od = Math.hypot(ox, oz), r = c.r + 0.35;
      if (od < r && od > 1e-3) { w.x = c.x + (ox / od) * r; w.z = c.z + (oz / od) * r; }
    }
    w.speed = step / dt;
  }

  // Runs straight away from `from`: at full pace at first, easing to a trot (see simulate).
  function flee(w, from) {
    w.state = 'flee';
    w.t = FLEE_TIME;
    w.from = { x: from.x, z: from.z };
    w.target = null;
  }

  const awayGoal = (w, from) => {
    const dx = w.x - from.x, dz = w.z - from.z, d = Math.hypot(dx, dz) || 1;
    return [w.x + (dx / d) * 10, w.z + (dz / d) * 10];
  };

  // A point on its ring around the nearest farmer, kept out of the torches' reach and inside the pass.
  function ringGoal(w, p, torches, dt) {
    w.angle += w.turn * (SPEED.prowl * 0.5 / w.ring) * dt;
    let gx = p.x, gz = p.z;
    for (let r = w.ring; r >= 4; r -= 1.5) {
      gx = p.x + Math.sin(w.angle) * r;
      gz = p.z + Math.cos(w.angle) * r;
      if (walkable(gx, gz)) break;
    }
    for (const t of torches) {
      const keep = SCARE[t.where] + 1.5, dx = gx - t.x, dz = gz - t.z, d = Math.hypot(dx, dz) || 1;
      if (d < keep) { gx = t.x + (dx / d) * keep; gz = t.z + (dz / d) * keep; }
    }
    return [gx, gz];
  }

  function spawn(spot, players) {
    const p = nearest(spot, players);
    wolves.push({
      ...spot, yaw: Math.atan2(p.x - spot.x, p.z - spot.z), state: 'prowl', t: 0, speed: 0, lastBite: -Infinity, target: null,
      angle: Math.atan2(spot.x - p.x, spot.z - p.z), ring: between(RING), turn: random() < 0.5 ? -1 : 1, leaving: 0,
    });
  }

  function simulate(dt) {
    clock += dt;
    const players = alivePlayers();
    const torches = fire.lit();
    const gloom = Math.max(0, ...players.map((p) => gloomAt(p.x, p.z)));
    const want = wantedPack({ wolves: levels.def.wolves, night: dayNight.skyNight ?? dayNight.night, gloom, alive: players.length, done: levels.run.done });
    if (!players.length) { wolves.length = 0; return; }

    spawnIn -= dt;
    if (wolves.length < want && spawnIn <= 0) {
      spawnIn = SPAWN_EVERY;
      const spot = findSpawn(players);
      if (spot) spawn(spot, players);
    }

    for (let i = wolves.length - 1; i >= 0; i--) {
      const w = wolves[i];
      const p = nearest(w, players);
      // Wolves no longer wanted run off; only the last one is removed, so the others keep their slot
      // in the snapshot (a guest would see them jump).
      if (i >= want) {
        w.leaving += dt;
        flee(w, p);
        move(w, ...awayGoal(w, p), SPEED.flee, dt);
        if (i === wolves.length - 1 && (flat(w, p) > GONE_AT || w.leaving > LEAVE_TIME)) wolves.pop();
        continue;
      }
      // Wanted again before it was gone: back to circling.
      if (w.leaving > 0) {
        w.leaving = 0;
        w.state = 'prowl';
        w.t = 0;
        w.angle = Math.atan2(w.x - p.x, w.z - p.z);
      }
      if (w.state !== 'flee' && scared(w, torches)) {
        flee(w, torches.reduce((a, b) => (flat(w, a) < flat(w, b) ? a : b)));
        lungeIn = between(LUNGE_PAUSE);
      }
      if (w.state === 'lunge') {
        w.t += dt;
        const prey = players.find((q) => q.id === w.target);
        if (!prey || w.t > LUNGE_GIVE_UP) {
          w.state = 'prowl';
          w.t = 0;
          w.target = null;
          lungeIn = between(LUNGE_PAUSE);
        } else {
          move(w, prey.x, prey.z, SPEED.lunge, dt);
          if (canBite(w, prey, clock)) {
            health.hurt(prey.id, BITE);
            w.lastBite = clock;
            flee(w, prey);
            lungeIn = between(LUNGE_PAUSE);
          }
        }
      } else if (w.state === 'flee') {
        w.t -= dt;
        move(w, ...awayGoal(w, w.from ?? p), SPEED.prowl + (SPEED.flee - SPEED.prowl) * Math.max(0, w.t / FLEE_TIME), dt);
        if (w.t <= 0) {
          w.state = 'prowl';
          w.t = 0;
          w.angle = Math.atan2(w.x - p.x, w.z - p.z);
        }
      } else {
        w.t += dt;
        const [gx, gz] = ringGoal(w, p, torches, dt);
        const off = Math.hypot(gx - w.x, gz - w.z);
        move(w, gx, gz, off > 6 ? Math.min(CATCH_UP, SPEED.prowl + (off - 6) * 0.3) : SPEED.prowl, dt);
      }
    }

    if (wolves.some((w) => w.state === 'lunge')) return;
    lungeIn -= dt;
    if (lungeIn > 0) return;
    const id = pickTarget(players, torches);
    const prey = players.find((q) => q.id === id);
    const hunter = prey && wolves.slice(0, want).filter((w) => w.state === 'prowl' && w.t > PROWL_FIRST && flat(w, prey) < LUNGE_FROM)
      .reduce((a, b) => (!a || flat(b, prey) < flat(a, prey) ? b : a), null);
    if (!hunter) { lungeIn = 0.5; return; }
    hunter.state = 'lunge';
    hunter.t = 0;
    hunter.target = id;
    lunged(hunter);
  }

  // Guests: the host's pack, a little in the past, between two snapshots.
  function playBack() {
    const s = buffer.sample(now());
    if (!s) return [];
    const a = s.a.state, b = s.b.state;
    return b.map((w, i) => {
      const from = a[i] ?? w;
      return { x: from.x + (w.x - from.x) * s.k, z: from.z + (w.z - from.z) * s.k, yaw: lerpAngle(from.yaw, w.yaw, s.k), state: w.state };
    });
  }

  function addModel() {
    const made = { ...createWolfModel(mats, eyeGlow, models.length + 1), x: 0, z: 0, yaw: 0 };
    group.add(made.root);
    models.push(made);
    return made;
  }

  function draw(list, dt) {
    group.visible = list.length > 0;
    const players = list.length ? alivePlayers() : [];
    list.forEach((w, i) => {
      const m = models[i] ?? addModel();
      const speed = m.root.visible && dt > 0 ? Math.hypot(w.x - m.x, w.z - m.z) / dt : 0;
      const turn = m.root.visible && dt > 0 ? Math.atan2(Math.sin(w.yaw - m.yaw), Math.cos(w.yaw - m.yaw)) / dt : 0;
      m.x = w.x; m.z = w.z; m.yaw = w.yaw;
      m.root.visible = true;
      m.root.position.set(w.x, groundHeight(w.x, w.z), w.z);
      m.root.rotation.y = w.yaw;
      const fx = Math.sin(w.yaw) * 0.35, fz = Math.cos(w.yaw) * 0.35;
      const ground = Math.atan2(groundHeight(w.x + fx, w.z + fz) - groundHeight(w.x - fx, w.z - fz), 0.7);
      const prey = nearest(w, players);
      const d = prey ? flat(w, prey) : Infinity;
      const look = prey ? Math.atan2(Math.sin(Math.atan2(prey.x - w.x, prey.z - w.z) - w.yaw), Math.cos(Math.atan2(prey.x - w.x, prey.z - w.z) - w.yaw)) : 0;
      m.pose(dt, { speed: Math.min(speed, 10), turn, state: w.state, look: d < 20 ? look : 0, close: d < 16, ground });
    });
    for (let i = list.length; i < models.length; i++) models[i].root.visible = false;
  }

  function glow() {
    const dark = Math.min(1, Math.max(dayNight.skyNight ?? dayNight.night ?? 0, levels.def.wolves ? 0.6 : 0));
    mats.fur.emissiveIntensity = 0.3 * dark;
    mats.dark.emissiveIntensity = 0.25 * dark;
  }

  function update(dt, isHost) {
    // About 30 ms a wolf: built when the level starts rather than one hitch per wolf mid-attack.
    if (levels.def.wolves && !models.length) while (models.length < MAX_WOLVES) addModel();
    glow();
    if (isHost) {
      simulate(dt);
      shown = wolves;
      draw(wolves, dt);
      return;
    }
    const list = playBack();
    list.forEach((w, i) => { if (w.state === 'lunge' && shownStates[i] !== 'lunge') lunged(w); });
    shownStates = list.map((w) => w.state);
    shown = list;
    draw(list, dt);
  }

  return {
    update,
    snapshot: () => wolves.slice(0, MAX_WOLVES).map(({ x, z, yaw, state }) => ({ x, z, yaw, state })),
    applySnapshot: (s, t = now()) => buffer.push(t, s.slice(0, MAX_WOLVES)),
    onLunge: (fn) => lungeListeners.push(fn),
    get list() { return wolves; },
    // The wolves as last drawn: simulated on the host, played back on a guest.
    get shown() { return shown; },
  };
}
