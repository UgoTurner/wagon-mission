import * as THREE from 'three';
import { setFurLight } from '../entities/character.js';

// A full day lasts DAY_SECONDS; nights pass twice as fast so most of the play is in daylight.
const DAY_SECONDS = 480;
const NIGHT_SPEEDUP = 2;

// Looks at three sun heights (sunDir.y): deep night, sunrise/sunset, full day.
const KEYS = [
  {
    // Very dark on the ground (a torch is needed), while the sky itself stays bright with stars and aurora.
    at: -0.15, zenith: '#040a1c', mid: '#0c1a3a', horizon: '#1b2c55', fog: '#020306',
    light: '#8fa8ff', lightI: 0.16, hemiSky: '#1c2850', hemiGround: '#070907', hemiI: 0.17, env: 0.0,
    day: [0.07, 0.08, 0.13], cloud: '#1b2438', cloudI: 0.3, glow: 1, fogNear: 8, fogFar: 70,
  },
  {
    at: 0.04, zenith: '#3b5799', mid: '#d48e6c', horizon: '#ffb47a', fog: '#e4a582',
    light: '#ff8a3d', lightI: 1.7, hemiSky: '#ffb98f', hemiGround: '#3e3a2a', hemiI: 0.8, env: 0.28,
    day: [0.85, 0.63, 0.5], cloud: '#ffb08a', cloudI: 0.6, glow: 0.3, fogNear: 50, fogFar: 380,
  },
  {
    at: 0.3, zenith: '#2f7fd8', mid: '#79b6ee', horizon: '#d4e9f7', fog: '#d4e9f7',
    light: '#ffe4b8', lightI: 3.2, hemiSky: '#d8e8ff', hemiGround: '#5a6b30', hemiI: 1.25, env: 0.5,
    day: [1, 1, 1], cloud: '#dfe9f5', cloudI: 0.75, glow: 0, fogNear: 60, fogFar: 450,
  },
].map((k) => ({
  ...k,
  ...Object.fromEntries(['zenith', 'mid', 'horizon', 'fog', 'light', 'hemiSky', 'hemiGround', 'cloud'].map((n) => [n, new THREE.Color(k[n])])),
  day: new THREE.Color(...k.day),
}));

const COLOR_KEYS = ['zenith', 'mid', 'horizon', 'fog', 'light', 'hemiSky', 'hemiGround', 'cloud', 'day'];
const NUM_KEYS = ['lightI', 'hemiI', 'env', 'cloudI', 'glow', 'fogNear', 'fogFar'];

// Filled in place every frame (no per-frame allocations).
const out = Object.fromEntries(COLOR_KEYS.map((n) => [n, new THREE.Color()]));
function sample(h) {
  const i = h <= KEYS[1].at ? 0 : 1;
  const a = KEYS[i], b = KEYS[i + 1];
  const k = THREE.MathUtils.smoothstep(h, a.at, b.at);
  for (const n of COLOR_KEYS) out[n].lerpColors(a[n], b[n], k);
  for (const n of NUM_KEYS) out[n] = THREE.MathUtils.lerp(a[n], b[n], k);
  return out;
}

// The pass's shade: grey, cold and misty under the cliffs and the trees. The gloom heads there
// straight, not through the sunset's oranges on its way to night.
const SHADE = {
  fog: new THREE.Color('#3b4146'), light: new THREE.Color('#b4bcc6'), hemiSky: new THREE.Color('#5a646e'), hemiGround: new THREE.Color('#1c1e19'),
  cloud: new THREE.Color('#2e3238'), day: new THREE.Color(0.45, 0.47, 0.52),
  lightI: 0.7, hemiI: 0.65, env: 0.12, cloudI: 0.35, glow: 0.7, fogNear: 10, fogFar: 140,
};
// Brightness and distances shrink by ratios (as the eye sees it), colours mix.
const RATIO_KEYS = ['lightI', 'hemiI', 'env', 'fogNear', 'fogFar'];
const shadeTo = {};
function shade(look, gloom) {
  if (gloom <= 0) return look;
  // At night the shade is just night.
  const night = KEYS[0], k = look.glow;
  for (const n of ['fog', 'light', 'hemiSky', 'hemiGround', 'cloud', 'day']) look[n].lerp((shadeTo[n] ??= new THREE.Color()).lerpColors(SHADE[n], night[n], k), gloom);
  for (const n of NUM_KEYS) {
    const to = THREE.MathUtils.lerp(SHADE[n], night[n], k);
    look[n] = RATIO_KEYS.includes(n) && look[n] > 0 && to > 0 ? look[n] * (to / look[n]) ** gloom : THREE.MathUtils.lerp(look[n], to, gloom);
  }
  return look;
}
// Seconds for the shown gloom to catch up with where the player stands.
const GLOOM_EASE = 1.5;

// The pass's gloom turns the sky to a storm, not to night: the clock may say noon there.
const STORM = { zenith: new THREE.Color('#16181d'), mid: new THREE.Color('#23262c'), horizon: new THREE.Color('#30333a') };

const NO_TINT = [1, 1, 1];
const POLLEN_DAY = new THREE.Color('#ffe08a'), POLLEN_NIGHT = new THREE.Color('#c6ff5e');

// Moves the sun across the sky and re-lights everything for the time of day: sky, fog, sun/moonlight,
// ambient, clouds, water, grass, fur, leaf glow; at night the pollen turns into fireflies and the mill
// lantern comes on.
export function createDayNight({ scene, sunDir, sun, hemi, sky, clouds, river, uniforms, pollen, butterflies, lantern, fastForward = false }) {
  let time = 0.36; // late morning
  let nightGlow = 0, skyGlow = 0, shown = 0;
  let fast = false;
  const lightDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3();
  const furSun = new THREE.Color(), furSky = new THREE.Color(), furGround = new THREE.Color();
  const skyU = sky.material.uniforms;

  // Materials that glow a little by day (leaves, blossoms) dim at night.
  const glowing = [];
  scene.traverse((o) => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) if (m.emissive && m.emissive.getHex() !== 0 && m !== clouds.userData.material && !glowing.some((g) => g.m === m)) glowing.push({ m, base: m.emissiveIntensity });
  });

  // T fast-forwards the clock (testing only: at night it calls the wolves).
  if (fastForward) {
    addEventListener('keydown', (e) => { if (e.code === 'KeyT' && !(e.target instanceof HTMLInputElement)) fast = true; });
    addEventListener('keyup', (e) => { if (e.code === 'KeyT') fast = false; });
  }

  // gloom: 0..1 darkening of this client's view only; sun, moon and shadows follow the real time.
  // A level's own tint on the light and the air (levels' `mood`), eased in when the level changes.
  const moodLight = new THREE.Color(1, 1, 1), moodFog = new THREE.Color(1, 1, 1), moodTo = new THREE.Color();
  // gloom: see below. mood: { light: [r, g, b], fog: [r, g, b] } factors, or nothing.
  function update(dt, gloom = 0, mood = null) {
    const night = sunDir.y < 0;
    time = (time + (dt * (fast ? 40 : 1) * (night ? NIGHT_SPEEDUP : 1)) / DAY_SECONDS) % 1;

    // Sun rises at 6:00 (time 0.25), peaks at noon, sets at 18:00, sweeping from east to west.
    const angle = (time - 0.25) * Math.PI * 2;
    const elevation = Math.asin(Math.sin(angle) * 0.9);
    const azimuth = THREE.MathUtils.degToRad(215) + (time - 0.5) * Math.PI * 1.4;
    sunDir.set(Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth));
    moonDir.copy(sunDir).negate();
    // The real sky first (sample() fills one shared object): stars and aurora only when it is night.
    const real = sample(sunDir.y);
    skyGlow = real.glow;
    shown += (gloom - shown) * (1 - Math.exp(-dt / GLOOM_EASE));
    const storm = shown * (1 - real.glow);
    for (const n of ['zenith', 'mid', 'horizon']) skyU[`u${n[0].toUpperCase()}${n.slice(1)}`].value.copy(real[n]).lerp(STORM[n], storm);
    skyU.uNight.value = real.glow;
    const look = shade(real, shown);
    const ease = 1 - Math.exp(-dt / 2.5);
    moodLight.lerp(moodTo.fromArray(mood?.light ?? NO_TINT), ease);
    moodFog.lerp(moodTo.fromArray(mood?.fog ?? NO_TINT), ease);
    look.light.multiply(moodLight);
    look.hemiSky.multiply(moodFog);
    look.fog.multiply(moodFog);

    // The key light is the sun by day and the moon by night; it never dips below a low angle so
    // shadows stay sensible.
    lightDir.copy(sunDir.y > -0.02 ? sunDir : moonDir);
    lightDir.y = Math.max(lightDir.y, 0.25);
    lightDir.normalize();

    sun.color.copy(look.light);
    sun.intensity = look.lightI;
    hemi.color.copy(look.hemiSky);
    hemi.groundColor.copy(look.hemiGround);
    hemi.intensity = look.hemiI;
    scene.environmentIntensity = look.env;
    scene.fog.color.copy(look.fog);
    scene.fog.near = look.fogNear;
    scene.fog.far = look.fogFar;
    skyU.uMoon.value.copy(moonDir);
    nightGlow = look.glow;
    skyU.uTime.value += dt;
    uniforms.uDayLight.value.copy(look.day);

    const cm = clouds.userData.material;
    cm.emissive.copy(look.cloud);
    cm.emissiveIntensity = look.cloudI;
    cm.color.copy(look.day);

    const ru = river.material.uniforms;
    ru.uSun.value.copy(lightDir);
    ru.uSky.value.copy(look.mid).lerp(look.horizon, 0.5);
    ru.uZenith.value.copy(look.zenith).lerp(look.mid, 0.4);
    ru.uSpecColor.value.copy(look.light).multiplyScalar(Math.min(1, look.lightI / 3.2) + 0.15);

    setFurLight(lightDir, furSun.copy(look.light).multiplyScalar(look.lightI * 0.5), furSky.copy(look.hemiSky).multiplyScalar(look.hemiI * 0.6), furGround.copy(look.hemiGround).multiplyScalar(look.hemiI * 0.48));
    const dayK = THREE.MathUtils.clamp(look.lightI / 3.2, 0, 1);
    for (const g of glowing) g.m.emissiveIntensity = g.base * (0.12 + 0.88 * dayK);

    pollen.material.uniforms.uGlow.value = look.glow;
    pollen.material.uniforms.uColor.value.lerpColors(POLLEN_DAY, POLLEN_NIGHT, look.glow);
    butterflies.group.visible = look.glow < 0.5;
    lantern.intensity = look.glow * 14;
    return lightDir;
  }

  return {
    update,
    get clock() {
      const minutes = Math.floor(time * 24 * 60);
      return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    },
    get isNight() { return sunDir.y < 0; },
    // 0 by day, 1 at full night (also 0.3 at sunrise/sunset).
    get night() { return nightGlow; },
    // The same without this client's gloom: the real sky, the same for every player.
    get skyNight() { return skyGlow; },
    // 0..1 through the day (0.25 sunrise, 0.5 noon, 0.75 sunset).
    get time() { return time; },
    set time(v) { time = v; },
  };
}
