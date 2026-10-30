import * as THREE from 'three';
import { heightAt, groundHeight, inPlay, gloomAt, PASS, WATER_LEVEL } from './world/geography.js';
import { passLane } from './world/pass.js';
import { SKY_HORIZON } from './world/sky.js';
import { createRenderer } from './core/renderer.js';
import { createLighting } from './core/lighting.js';
import { createWorld } from './world/index.js';
import { createBridge } from './world/bridge.js';
import { createDayNight } from './world/daynight.js';
import { createHerd } from './fauna/cow.js';
import { createPlayer } from './entities/player.js';
import { createWagon } from './entities/wagon.js';
import { createBot, BOT_ORDERS } from './entities/bot.js';
import { createCharacter, SKINS } from './entities/character.js';
import { createRope } from './items/rope.js';
import { createActors } from './net/actors.js';
import { createChock } from './items/chock.js';
import { createMilk } from './items/milk.js';
import { createFire } from './items/fire.js';
import { createPickups } from './items/pickups.js';
import { createTyres } from './items/tyres.js';
import { scatter } from './game/scatter.js';
import { createBag } from './game/bag.js';
import { createInteractions } from './game/interact.js';
import { createGoal } from './game/goal.js';
import { createLevels } from './game/levels.js';
import { createLobby } from './ui/lobby.js';
import { createLobbyView } from './ui/lobbyView.js';
import { createHud } from './ui/hud.js';
import { createCompass } from './ui/compass.js';
import { createPortraits } from './ui/portraits.js';
import { nameTag } from './ui/nametag.js';
import { createSession } from './net/session.js';
import { createSync } from './net/sync.js';
import { createRemoteFarmers } from './net/remoteFarmers.js';

const params = new URLSearchParams(location.search);
const debug = params.has('debug');
// Fixed resolution: adaptive switching made the image pump and flicker.
const pixelRatio = params.has('pr') ? parseFloat(params.get('pr')) : Math.min(devicePixelRatio, 1);
const { renderer, scene, camera } = createRenderer({ pixelRatio, fogColor: SKY_HORIZON });

const uniforms = { uTime: { value: 0 }, uCamPos: { value: camera.position }, uPlayer: { value: new THREE.Vector3() }, uDayLight: { value: new THREE.Color(1, 1, 1) },
  uTorchPos: { value: new THREE.Vector3(0, -1000, 0) }, uTorchLight: { value: new THREE.Color(0, 0, 0) } };

const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(56), THREE.MathUtils.degToRad(215));
const world = createWorld({ renderer, scene, uniforms, sunDir });
const lighting = createLighting(renderer, scene, sunDir);
const { mill, millPos, crossing, trees, staticColliders } = world;

// The four flags (where and why: see createWorld).
const cartStart = mill.userData.cartStart;
const [goal, goal2, goal3, goal4] = world.flagSpots.map(({ center, from }) => createGoal(scene, center, from, staticColliders));
const wagon = createWagon(scene, cartStart, staticColliders);
// Updated in place every frame so the cows keep out of the wagon's way wherever it goes.
const wagonObstacles = wagon.colliders();
const herd = createHerd(9, world.isBlocked, world.pasture, [staticColliders, wagonObstacles]);
herd.forEach((c) => scene.add(c.root));

const character = createCharacter();
scene.add(character.root);
const actors = createActors();
const rope = createRope(scene, mill.userData.ropeStart, wagon, trees.colliders, actors);
const chock = createChock(scene, mill.userData.chockStart, wagon, actors);
// Matches next to the rope and chock; logs along both level routes.
const { chockStart, ropeStart } = mill.userData;
const seg = (a, b) => ({ a, b, length: Math.hypot(b.x - a.x, b.z - a.z) });
const bag = createBag();
const fire = createFire({
  scene, wagon, actors, bag, uniforms,
  matchesSpot: { x: chockStart.x + (chockStart.x - ropeStart.x) * 0.9, z: chockStart.z + (chockStart.z - ropeStart.z) * 0.9 },
  route: [seg(cartStart, goal.center), seg(goal.center, goal2.center)],
  obstacles: staticColliders,
});
const bridge = createBridge({ scene, character, uniforms, colliders: staticColliders, fire, actors });
wagon.setBridge(bridge);
// A carton of milk half way along the level 2 route.
const milk = createMilk(scene, { x: THREE.MathUtils.lerp(goal.center.x, goal2.center.x, 0.45), z: THREE.MathUtils.lerp(goal.center.z, goal2.center.z, 0.45) }, actors);

// Extra finds off the routes, from one seeded scatter (every client builds the same, in the same order).
const jettyEnd = crossing.toWorld(crossing.JETTY_END, 0);
const bankEnd = crossing.toWorld(-crossing.JETTY_END, 0);
const stonesStart = { x: passLane(PASS.rocksFrom), z: PASS.rocksFrom };
const stonesRoute = [];
for (let z = PASS.rocksFrom, last = stonesStart; z > PASS.rocksTo; z -= 8) {
  const next = { x: passLane(Math.max(z - 8, PASS.rocksTo)), z: Math.max(z - 8, PASS.rocksTo) };
  stonesRoute.push({ a: last, b: next });
  last = next;
}
const isFree = (x, z) => inPlay(x, z) && groundHeight(x, z) > WATER_LEVEL + 0.3
  && !staticColliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1) && !crossing.blocks(x, z);
// Per zone: nails, strips, honey, match boxes, branches. The pass is narrow: its spots may sit closer than 8 m.
const zones = [
  { route: [seg(cartStart, goal.center)], seed: 101, n: [3, 1, 2, 1, 0] },
  { route: [seg(goal.center, goal2.center)], seed: 202, n: [3, 2, 2, 1, 0] },
  { route: [seg(goal2.center, jettyEnd), seg(jettyEnd, bankEnd), seg(bankEnd, goal3.center)], seed: 303, n: [2, 1, 2, 1, 4] },
  { route: [seg(goal3.center, stonesStart)], seed: 404, n: [4, 2, 2, 1, 5], fallbackNear: 3 },
  { route: stonesRoute, seed: 505, n: [0, 0, 0, 0, 3], fallbackNear: 3, swarm: true },
];
const pickupSpots = [];
zones.forEach(({ route, seed, n, fallbackNear, swarm }) => {
  const found = scatter({ route, count: n.reduce((a, b) => a + b, 0), near: [8, 25], seed, isFree, fallbackNear });
  const kinds = ['nails', 'strips', 'honey', 'box', 'branch'].flatMap((k, i) => Array(n[i]).fill(k));
  found.forEach((spot, i) => {
    if (kinds[i] === 'box') fire.addMatchBox(spot.x, spot.z, 3);
    else if (kinds[i] === 'branch') fire.addBranch(spot.x, spot.z, swarm || i % 2 === 0);
    else pickupSpots.push({ kind: kinds[i], ...spot });
  });
});
const pickups = createPickups({ scene, bag, health: { heal() {} }, spots: pickupSpots });
const tyres = createTyres({ wagon, bag, actors });
const interactions = createInteractions({ bridge, fire, milk, chock, rope, tyres, pickups });

// Cows and bot move every frame: their collider objects are reused, only the fields change.
const herdObstacles = herd.map(() => ({ x: 0, z: 0, r: 0 }));
const botObstacle = { x: 0, z: 0, r: 0.3 };
const dynamicColliders = [...herdObstacles, ...wagonObstacles, botObstacle];
// The other players' farmers (online only).
const skinById = (id) => SKINS.find((s) => s.id === id) ?? SKINS[0];
function makeRemoteCharacter(name, skin) {
  const c = createCharacter();
  c.setSkin(skinById(skin));
  const tag = nameTag(name);
  tag.position.y = c.height + 0.2;
  c.root.add(tag);
  scene.add(c.root);
  return { root: c.root, update: (dt, o) => c.update(dt, o), setSkin: (id) => c.setSkin(skinById(id)), setName: (n) => tag.userData.setText(n), dispose: () => scene.remove(c.root), character: c };
}
const session = createSession();
const remote = createRemoteFarmers({ wagon, isHost: () => session.role === 'host', makeCharacter: makeRemoteCharacter, actors, chopOf: (id) => bridge.chop(id) });
wagon.setTakenElsewhere(remote.holds);
const allDynamic = () => (remote.colliders.length ? [...dynamicColliders, ...remote.colliders] : dynamicColliders);
const player = createPlayer(camera, renderer.domElement, staticColliders, allDynamic, character, wagon, rope, milk, fire, bridge, actors, (pos, facing) => sync.use(pos, facing));
actors.set(actors.self, { character, position: player.position, getFacing: () => player.facing });
// A helper farmer in orange, starting next to the player.
const start = mill.userData.playerStart;
const botColors = { skin: '#b0571f', root: '#a84f1a', tip: '#f4b56a', ribbon: '#2f6fb0' };
const botCharacter = createCharacter(botColors);
const bot = createBot(scene, {
  start: { x: start.x + 1.5, z: start.z + 0.8 },
  colliders: staticColliders,
  wagon, player, rope,
  character: botCharacter,
});
// Everyone on the team counts, bots included.
const bots = [bot];
wagon.setFarmers(1 + bots.length);

const levels = createLevels({
  scene, wagon, player, bot, milk, bridge,
  cheerers: [character, botCharacter],
  levels: [
    { goal, start: cartStart },
    { goal: goal2, start: { x: goal.center.x, z: goal.center.z, yaw: Math.atan2(goal2.center.x - goal.center.x, goal2.center.z - goal.center.z) } },
    { goal: goal3, start: { x: goal2.center.x, z: goal2.center.z, yaw: Math.atan2(jettyEnd.x - goal2.center.x, jettyEnd.z - goal2.center.z) } },
    { goal: goal4, start: { x: goal3.center.x, z: goal3.center.z, yaw: Math.atan2(passLane(PASS.rocksFrom) - goal3.center.x, PASS.rocksFrom - goal3.center.z) } },
  ],
});
addEventListener('keydown', (e) => {
  if (!player.controls.isLocked || e.repeat) return;
  // Only whoever runs the world can restart or skip a level.
  const runsWorld = session.role !== 'guest';
  // R: back to the start of the current level.
  if (e.code === 'KeyR' && runsWorld) levels.start(levels.index, true);
  // 0: skip straight to the next level (for testing).
  if (e.code === 'Digit0' && runsWorld && !levels.last) levels.start(levels.index + 1, true);
  if (BOT_ORDERS[e.code] && sync.botActive) bot.command(BOT_ORDERS[e.code].id);
});
player.spawn(start.x, start.z, start.lookX, start.lookZ);

// The player's name over their head: shown in the lobby only (in game, names are for the others).
const playerTag = nameTag('Worker');
playerTag.position.y = character.height + 0.2;
character.root.add(playerTag);

const overlay = document.getElementById('overlay');
overlay.addEventListener('click', () => player.controls.lock());
player.controls.addEventListener('lock', () => overlay.classList.add('hidden'));
player.controls.addEventListener('unlock', () => overlay.classList.remove('hidden'));

let chosenSkin = SKINS[0];
const lobbyOthers = [{ name: 'Bot', colors: botColors, role: 'Helper bot' }];
// Lobby first: the farmer stands by the mill facing the camera while the player picks a character and a name.
let joined = null;
const lobby = createLobby({
  skins: SKINS,
  others: lobbyOthers,
  onHost: async ({ name, skin }) => {
    const opened = await session.host({ name, skin: skin.id });
    sync.begin();
    return opened;
  },
  onJoin: async (code, { name, skin }) => { ({ snapshot: joined } = await session.join(code, { name, skin: skin.id })); },
  onChange: ({ name, skin }) => { playerTag.userData.setText(name); character.setSkin(skin); chosenSkin = skin; },
  onPlay: () => {
    // Into the game: camera behind the farmer, looking the way they face; a click captures the mouse.
    player.spawn(start.x, start.z, start.lookX, start.lookZ, true);
    playerTag.visible = false;
    character.stopWave();
    // Bot back at its starting spot beside the player (its lobby spot is in front of this camera).
    bot.position.set(start.x + 1.5, heightAt(start.x + 1.5, start.z + 0.8), start.z + 0.8);
    bot.command('auto');
    // A guest starts by the wagon wherever the host has got to.
    if (session.role === 'guest') sync.begin(joined);
    overlay.classList.remove('hidden');
    player.controls.lock();
  },
});
renderer.domElement.addEventListener('click', () => { if (!player.controls.isLocked && !lobby.open) player.controls.lock(); });
// The lobby lists who is in the online game; just the bot while nobody has joined.
session.on('roster', (players) => {
  const others = players.filter((p) => p.id !== session.selfId)
    .map((p) => ({ name: p.name, colors: skinById(p.skin).colors, portrait: skinById(p.skin).portrait, role: p.host ? 'Host' : 'Colleague' }));
  lobby.setPlayers(others.length ? others : lobbyOthers);
});
// The farmer turns their back to the mill and the wagon (between them), so the camera facing the
// farmer has the mill, the wagon and the river behind them.
const lobbyFace = Math.atan2(start.x - (millPos.x + cartStart.x) / 2, start.z - (millPos.z + cartStart.z) / 2);
const lobbyView = createLobbyView({ camera, canvas: renderer.domElement, character, player, uniforms, face: lobbyFace, isOpen: () => lobby.open });
{
  // The bot waits a step behind, on the far side from the panel, so the player's farmer stays the star.
  const fx = Math.sin(lobbyFace), fz = Math.cos(lobbyFace);
  const bx = start.x + fz * 1.3 - fx * 1.6, bz = start.z - fx * 1.3 - fz * 1.6;
  bot.position.set(bx, heightAt(bx, bz), bz);
  bot.command('wait');
}

// A warm lantern glow by the mill door, lit at night.
const lantern = new THREE.PointLight('#ffb35c', 0, 22, 1.4);
lantern.position.set(millPos.x + (start.x - millPos.x) * 0.25, heightAt(millPos.x, millPos.z) + 2.2, millPos.z + (start.z - millPos.z) * 0.25);
scene.add(lantern);
const dayNight = createDayNight({ scene, sunDir, sun: lighting.sun, hemi: lighting.hemi, sky: world.sky, clouds: world.clouds, river: world.parts.river, uniforms, pollen: world.parts.pollen, butterflies: world.butterflies, lantern });

const hud = createHud();
hud.showFps(debug);
const compass = createCompass(camera, [
  { glyph: '◆', color: '#ffd75e', target: () => levels.current.center },
  { glyph: '■', color: '#c98a52', target: () => wagon.root.position },
]);
const sync = createSync({
  session, wagon, levels, dayNight, player, bot, remote, actors, interactions,
  items: { chock, milk, fire, bridge, rope, bag, pickups, tyres },
  setFarmers: (n) => { wagon.setFarmers(n); hudState.farmers = n; },
  // Nothing left to play here: back to the lobby.
  onHostLost: () => setTimeout(() => location.reload(), 3000),
});
const hudState = { actors, interactions, sync, levels, wagon, farmers: 1 + bots.length, bridge, fire, bag, milk, chock, rope, bot, player, dayNight, pixelRatio };

function syncObstacles() {
  wagon.colliders().forEach((c, i) => Object.assign(wagonObstacles[i], c));
  herd.forEach((c, i) => {
    const o = herdObstacles[i];
    o.x = c.root.position.x; o.z = c.root.position.z; o.r = 0.9 * c.scale;
  });
  botObstacle.x = bot.position.x; botObstacle.z = bot.position.z;
  botObstacle.r = sync.botActive ? 0.3 : 0;
}
syncObstacles();

const clock = new THREE.Clock();
// One step of the world, without drawing.
function frame(dt) {
  uniforms.uTime.value += dt;

  rope.beginFrame();
  player.update(dt);
  sync.pullRope();
  if (lobby.open) lobbyView.update(dt);
  botCharacter.root.visible = sync.botActive;
  if (sync.botActive) bot.update(dt);
  wagon.update(dt);
  rope.update();
  chock.update();
  tyres.update(dt);
  milk.update(dt);
  fire.update(dt, uniforms.uTime.value, player.position, dayNight.night);
  bridge.update(dt, (id) => actors.get(id)?.position);
  levels.update(dt);
  sync.update(dt);
  hud.update(dt, hudState);

  uniforms.uPlayer.value.copy(player.position);
  herd.forEach((c) => c.update(dt, player.position, herd));
  syncObstacles();

  lighting.update(dayNight.update(dt, gloomAt(player.position.x, player.position.z)), camera.position);
  compass.update();
  world.update(dt, camera, player.position);
}
renderer.setAnimationLoop(() => {
  frame(Math.min(clock.getDelta(), 0.05));
  renderer.render(scene, camera);
});

// Debug handle for the console and the screenshot scripts.
if (import.meta.env.DEV || debug) {
  window.game = { step: (dt) => frame(dt), interactions, actors, session, sync, remote, ...world, SKINS, bridge, goal, goal2, goal3, goal4, fire, bag, pickups, tyres, dayNight, gloomAt, milk, chock, levels, startLevel: levels.start, bot, rope, wagon, character, uniforms, player, camera, scene, herd, renderer, heightAt, world };
}

// Lift the loading screen once every material has been compiled and a few frames drawn: until then
// the first frames stutter and pop while shaders compile on first sight.
const loading = document.getElementById('loading');
const portrait = createPortraits(renderer);
// Every outfit is built and compiled behind the loading screen, so switching skins in the lobby is
// instant; each gets its portrait on the way.
(async () => {
  for (const skin of SKINS) {
    character.setSkin(skin);
    await renderer.compileAsync(scene, camera).catch(() => {});
    skin.portrait = portrait(character);
  }
  lobbyOthers[0].portrait = portrait(botCharacter);
  character.setSkin(chosenSkin);
  lobby.refresh();
})().then(() => new Promise((done) => {
  let frames = 0;
  const tick = () => (++frames >= 30 ? done() : requestAnimationFrame(tick));
  requestAnimationFrame(tick);
})).then(() => loading.classList.add('done'));
