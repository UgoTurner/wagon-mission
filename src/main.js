import * as THREE from 'three';
import { heightAt, groundHeight, inPlay, gloomAt, shadeAt, WATER_LEVEL } from './world/geography.js';
import { SKY_HORIZON } from './world/sky.js';
import { createRenderer } from './core/renderer.js';
import { createPost } from './core/post.js';
import { createGraphicsMenu } from './ui/graphics.js';
import { createLighting } from './core/lighting.js';
import { createWorld } from './world/index.js';
import { createBridge } from './world/bridge.js';
import { createDayNight } from './world/daynight.js';
import { createHerd } from './fauna/cow.js';
import { createWolves } from './fauna/wolf.js';
import { createHowls } from './audio/howls.js';
import { createPlayer } from './entities/player.js';
import { createWagon } from './entities/wagon.js';
import { createBot, BOT_ORDERS } from './entities/bot.js';
import { createCharacter, updateFurDetail, setChill, SKINS } from './entities/character.js';
import { dropSmallShadows } from './core/shadows.js';
import { createWagonDust } from './entities/wagonDust.js';
import { createRope } from './items/rope.js';
import { createActors } from './net/actors.js';
import { createChock } from './items/chock.js';
import { createMilk } from './items/milk.js';
import { createFire } from './items/fire.js';
import { createPickups } from './items/pickups.js';
import { createWorkshop } from './game/workshop.js';
import { createWorkshopScreen } from './ui/workshop.js';
import { MATERIALS, UPGRADES } from './game/catalog.js';
import { scatter, caches } from './game/scatter.js';
import { createBag, createPacks } from './game/bag.js';
import { createHealth, collapse } from './game/health.js';
import { createInteractions } from './game/interact.js';
import { createGoal } from './game/goal.js';
import { createLevels } from './game/levels.js';
import { flagSpots, layOut } from './levels/index.js';
import { createCheckpoint } from './game/checkpoint.js';
import { createVote } from './game/vote.js';
import { createRescue } from './game/rescue.js';
import { createLobby } from './ui/lobby.js';
import { invitedCode } from './net/protocol.js';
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
const { renderer, scene, camera } = createRenderer({ fogColor: SKY_HORIZON });
// Filled in once the world is built: what the quality setting changes besides the image itself.
let applyQuality = () => {};
const post = createPost({ renderer, scene, camera, forcedPixelRatio: params.has('pr') ? parseFloat(params.get('pr')) : null, onChange: (q) => applyQuality(q) });
createGraphicsMenu(post);

const uniforms = { uTime: { value: 0 }, uCamPos: { value: camera.position }, uPlayer: { value: new THREE.Vector3() }, uWagon: { value: new THREE.Vector3(0, -1000, 0) }, uPixelRatio: { value: 1 }, uDayLight: { value: new THREE.Color(1, 1, 1) },
  uTorchPos: { value: new THREE.Vector3(0, -1000, 0) }, uTorchLight: { value: new THREE.Color(0, 0, 0) } };

const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(56), THREE.MathUtils.degToRad(215));
const world = createWorld({ renderer, scene, uniforms, sunDir, placeFlags: flagSpots });
const lighting = createLighting(renderer, scene, sunDir);
const grassFull = [world.parts.grassNear, world.parts.grassFar].map((g) => ({ geo: g.geometry, count: g.geometry.instanceCount }));
let furLayers = 30;
applyQuality = (s) => {
  // ?fur=N tries another number of fur layers, to find how few still look right.
  furLayers = params.has('fur') ? parseInt(params.get('fur'), 10) || 30 : s.fur;
  lighting.setShadows(s.shadows !== 'off', s.shadows === 'low' ? 1024 : 2048);
  world.parts.terrain.userData.setDetail(s.ground);
  for (const { geo, count } of grassFull) geo.instanceCount = Math.round(count * s.grass);
  // Point sizes are in drawn pixels: without this the particles grow as the resolution drops.
  uniforms.uPixelRatio.value = post.pixelRatio;
};
post.start();
const { mill, millPos, crossing, trees, staticColliders } = world;

const cartStart = mill.userData.cartStart;
const goals = world.flagSpots.map(({ center, from }) => createGoal(scene, center, from, staticColliders));
const levelLayout = layOut({ crossing, cartStart }, world.flagSpots);
const wagon = createWagon(scene, cartStart, staticColliders);
// Updated in place every frame so the cows keep out of the wagon's way wherever it goes.
const wagonObstacles = wagon.colliders();
const wagonDust = createWagonDust(scene, uniforms);
const herd = createHerd(9, world.isBlocked, world.pasture, [staticColliders, wagonObstacles]);
herd.forEach((c) => { scene.add(c.root); dropSmallShadows(c.root, 0.12); });
dropSmallShadows(mill, 0.25);

const character = createCharacter();
scene.add(character.root);
const actors = createActors();
const health = createHealth();
// Solo or hosting, the local farmer is tracked from the start; online the roster takes over.
health.join(actors.self);
// The rope goes round the trees, and round the stump at the mouth of the dark woods (level 4).
const rope = createRope(scene, mill.userData.ropeStart, wagon, [...trees.colliders, world.forest.ropeStump], actors);
const chock = createChock(scene, mill.userData.chockStart, wagon);
// Matches next to the rope and chock; logs along the routes of the levels that ask for them.
const { chockStart, ropeStart } = mill.userData;
// Materials go straight into the wagon's store (the team's); matches into the finder's own bag.
const store = createBag(Object.keys(MATERIALS));
// Debug starts with every upgrade's materials in the wagon and matches in each bag, so testing needs no looting.
if (debug) for (const up of Object.values(UPGRADES)) for (const [kind, n] of Object.entries(up.cost)) store.add(kind, n * up.max);
const packs = createPacks(debug ? { matches: 20 } : {});
const fire = createFire({
  scene, wagon, actors, packs, uniforms,
  matchesSpot: { x: chockStart.x + (chockStart.x - ropeStart.x) * 0.9, z: chockStart.z + (chockStart.z - ropeStart.z) * 0.9 },
  route: levelLayout.filter((l) => l.def.branchesAlong).flatMap((l) => l.route),
  obstacles: staticColliders,
});
const bridge = createBridge({ scene, character, uniforms, colliders: staticColliders, fire, actors });
wagon.setBridge(bridge);
const milk = createMilk(scene, levelLayout.flatMap((l, level) => l.milk.map((spot) => ({ ...spot, level }))), actors);

// Extra finds off the routes, from seeded scatters (every client builds the same, in the same order).
// Wood and matches lie near the way: the fires need them. Of the materials and honey a third does too;
// the rest, and the headlight's parts, wait in caches well off it, a reward for whoever goes looking.
const isFree = (x, z) => inPlay(x, z) && groundHeight(x, z) > WATER_LEVEL + 0.3
  && !staticColliders.some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 1) && !crossing.blocks(x, z);
const FIND_KINDS = [...Object.keys(MATERIALS), 'honey', 'box', 'branch'];
const NEAR_ONLY = ['box', 'branch'];
const pickupSpots = [];
levelLayout.flatMap((l, level) => l.finds.map((find) => ({ ...find, level }))).forEach(({ route, seed, fallbackNear, swarm, level, ...counts }) => {
  const near = [], left = {};
  for (const k of FIND_KINDS) {
    const n = counts[k] ?? 0, keep = NEAR_ONLY.includes(k) ? n : MATERIALS[k]?.unique ? 0 : Math.ceil(n / 3);
    near.push(...Array(keep).fill(k));
    left[k] = n - keep;
  }
  // Dealt in turn, so a cache mixes its kinds.
  const hidden = [];
  while (FIND_KINDS.some((k) => left[k] > 0)) for (const k of FIND_KINDS) if (left[k] > 0) { hidden.push(k); left[k]--; }
  const cached = caches({ route, count: hidden.length, seed: seed + 1, isFree });
  // What found no cache goes back near the way.
  near.push(...hidden.splice(cached.length));
  const found = scatter({ route, count: near.length, near: [8, 25], seed, isFree, fallbackNear });
  [...found.map((spot, i) => ({ spot, kind: near[i], i })), ...cached.map((spot, i) => ({ spot, kind: hidden[i], i }))].forEach(({ spot, kind, i }) => {
    if (kind === 'box') fire.addMatchBox(spot.x, spot.z, 3);
    else if (kind === 'branch') fire.addBranch(spot.x, spot.z, swarm || i % 2 === 0);
    else pickupSpots.push({ kind, level, ...spot });
  });
});
const pickups = createPickups({ scene, store, health, spots: pickupSpots });
const workshop = createWorkshop({ wagon, store, actors, health });
const nameOf = (id) => session.players.find((p) => p.id === id)?.name ?? 'Farmer';
const rescue = createRescue({ health, positionOf: (id) => actors.get(id)?.position, nameOf });
const vote = createVote();
const interactions = createInteractions({ bridge, fire, milk, chock, rope, pickups, rescue, workshop });
// The host drops whatever a fallen farmer held; guests get the result in the world snapshot.
health.on('died', (id) => { const p = actors.get(id)?.position; if (p && session.role !== 'guest') interactions.releaseActor(id, { x: p.x, y: p.y, z: p.z }); });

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
  return { root: c.root, update: (dt, o) => c.update(dt, o), setSkin: (id) => c.setSkin(skinById(id)), setName: (n) => tag.userData.setText(n), dispose: () => { scene.remove(c.root); c.dispose(); }, character: c };
}
const session = createSession();
const remote = createRemoteFarmers({ wagon, isHost: () => session.role === 'host', makeCharacter: makeRemoteCharacter, actors, chopOf: (id) => bridge.chop(id) });
wagon.setTakenElsewhere(remote.holds);
const allDynamic = () => (remote.colliders.length ? [...dynamicColliders, ...remote.colliders] : dynamicColliders);
const player = createPlayer(camera, renderer.domElement, staticColliders, allDynamic, character, wagon, rope, milk, fire, bridge, actors, (pos, facing, key) => sync.use(pos, facing, key));
actors.set(actors.self, { character, position: player.position, getFacing: () => player.facing });
// A helper farmer in orange, starting next to the player.
const start = mill.userData.playerStart;
const botColors = { skin: '#b0571f', root: '#a84f1a', tip: '#f4b56a', ribbon: '#2f6fb0' };
const botCharacter = createCharacter(botColors);
// Dressed like any farmer (the bag at the belt comes with the outfit).
botCharacter.setSkin({ colors: botColors });
const bot = createBot(scene, {
  start: { x: start.x + 1.5, z: start.z + 0.8 },
  colliders: staticColliders,
  wagon, player, rope,
  character: botCharacter,
});
// The wagon's upgrades count as gathered items: made during a level, they come off again on its restart.
const upgrades = { snapshot: () => wagon.state.upgrades, applySnapshot: (u) => { wagon.state.upgrades = u; } };
const levels = createLevels({
  scene, wagon, player, bot, health,
  items: { milk, bridge },
  checkpoint: createCheckpoint({ store, packs, pickups, fire, upgrades }),
  workshop,
  cheerers: [character, botCharacter],
  levels: levelLayout.map(({ def, start, afterFall }, i) => ({ def, start, afterFall, goal: goals[i] })),
  onStart: (i) => stockUp(i),
});
// Debug: the rope, the chock and a carton of milk in the bag of whoever runs the world, on every level start.
function stockUp(i) {
  if (!debug || session.role === 'guest') return;
  rope.give(actors.self);
  chock.give(actors.self);
  milk.give(actors.self, i);
}
stockUp(0);
// R restarts the level: held for RESTART_HOLD (so a stray press does nothing), then agreed by every player online.
const RESTART_HOLD = 1;
let restartHeld = null;
addEventListener('keydown', (e) => {
  // Tab would move the focus out of the game.
  if (e.code === 'Tab' && player.controls.isLocked) e.preventDefault();
  if (!player.controls.isLocked || e.repeat) return;
  if (e.code === 'KeyR') restartHeld = 0;
  // 0: skip straight to the next level (testing only; whoever runs the world).
  if (e.code === 'Digit0' && debug && session.role !== 'guest' && !levels.last) levels.start(levels.index + 1, true);
  if (e.code === 'Tab' && sync.botActive) bot.command(BOT_ORDERS[(BOT_ORDERS.findIndex((o) => o.id === bot.order) + 1) % BOT_ORDERS.length].id);
});
addEventListener('keyup', (e) => { if (e.code === 'KeyR') restartHeld = null; });
player.spawn(start.x, start.z, start.lookX, start.lookZ);

// The player's name over their head: shown in the lobby only (in game, names are for the others).
const playerTag = nameTag('Farmer');
playerTag.position.y = character.height + 0.2;
character.root.add(playerTag);

const howls = createHowls();
const overlay = document.getElementById('overlay');
overlay.addEventListener('click', () => { howls.unlock(); player.controls.lock(); });
player.controls.addEventListener('lock', () => { overlay.classList.add('hidden'); howls.unlock(); });
player.controls.addEventListener('unlock', () => { if (!workshopScreen.isOpen) overlay.classList.remove('hidden'); });

let chosenSkin = SKINS[0];
const lobbyOthers = [{ name: 'Bot', colors: botColors, role: 'Helper bot' }];
// Lobby first: the farmer stands by the mill facing the camera while the player picks a character and a name.
let joined = null;
// Read once, then taken off the address: a reload (the host left) must not knock at a game that is over.
const invite = invitedCode(location.search);
if (invite) history.replaceState(null, '', location.pathname);
const lobby = createLobby({
  skins: SKINS,
  others: lobbyOthers,
  invite,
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
renderer.domElement.addEventListener('click', () => { if (!player.controls.isLocked && !lobby.open && !workshopScreen.isOpen) player.controls.lock(); });
// The lobby lists who is in the online game; just the bot while nobody has joined.
session.on('roster', (players) => {
  const others = players.filter((p) => p.id !== session.selfId)
    .map((p) => ({ name: p.name, colors: skinById(p.skin).colors, portrait: skinById(p.skin).portrait, role: p.host ? 'Host' : '' }));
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
const dayNight = createDayNight({ scene, sunDir, sun: lighting.sun, hemi: lighting.hemi, sky: world.sky, clouds: world.clouds, river: world.parts.river, uniforms, pollen: world.parts.pollen, butterflies: world.butterflies, lantern, fastForward: debug });

const wolves = createWolves({ scene, actors, health, fire, levels, dayNight, colliders: staticColliders });

// Direction of a point on screen: -1 (left) .. 1 (right) relative to where the camera looks.
const panOf = (x, z) => {
  const dx = x - camera.position.x, dz = z - camera.position.z, d = Math.hypot(dx, dz) || 1;
  const f = camera.getWorldDirection(new THREE.Vector3());
  return Math.max(-1, Math.min(1, (dx * -f.z + dz * f.x) / (d * (Math.hypot(f.x, f.z) || 1))));
};
wolves.onLunge(({ x, z }) => howls.growl(panOf(x, z), Math.max(0.2, 1 - Math.hypot(x - player.position.x, z - player.position.z) / 40)));
function updateHowls(dt) {
  let nearest = null, pan = 0;
  for (const w of wolves.shown) {
    const d = Math.hypot(w.x - player.position.x, w.z - player.position.z);
    if (nearest === null || d < nearest) { nearest = d; pan = panOf(w.x, w.z); }
  }
  howls.update(dt, { pack: !!levels.def.wolves, night: dayNight.night, nearestWolf: nearest, pan });
}

const hud = createHud();
hud.showFps(debug);
const compass = createCompass(camera, [
  { glyph: '◆', color: '#ffd75e', target: () => levels.current.center },
  { glyph: '■', color: '#c98a52', target: () => wagon.root.position },
]);
const sync = createSync({
  session, wagon, levels, dayNight, player, bot, remote, actors, interactions,
  items: { chock, milk, fire, bridge, rope, store, packs, pickups, workshop, vote, rescue }, health, wolves,
  onVote: (id) => { if (vote.press(id, playerIds())) restartLevel(); },
  // Nothing left to play here: back to the lobby.
  onHostLost: () => setTimeout(() => location.reload(), 3000),
});
const hudState = { get players() { return playerIds(); }, get restartHeld() { return restartHeld === null ? null : restartHeld / RESTART_HOLD; }, vote, rescue, nameOf, health, actors, interactions, sync, workshop, levels, wagon, farmers: 0, bridge, fire, store, packs, pickups, milk, chock, rope, bot, player, dayNight, get pixelRatio() { return post.pixelRatio; }, get perf() { return perf; } };
const workshopScreen = createWorkshopScreen({ workshop, sync, store, player, wagon, camera, actors, nameOf, overlay });

// Everyone down restarts the level; one down gets back up (host only: guests get both in the world).
// A farmer helped up stands where they lay; any other comes back by the wagon.
function updateHealth(dt) {
  if (session.role !== 'guest') {
    if (!levels.run.done && health.allDead(playerIds())) { health.reviveAll(); restartLevel(); }
    rescue.update(dt);
  }
  const alive = health.alive(actors.self);
  if (alive === player.dead) {
    player.setDead(!alive);
    if (alive && !rescue.revivedBy(actors.self)) sync.respawn();
  }
  for (const id of health.ids()) {
    const root = actors.get(id)?.character?.root;
    if (root) collapse(root, !health.alive(id), dt);
  }
}

// A vote is about the level it was opened on; one that lapses or loses its players closes by itself.
let voteLevel = 0;
function updateRestart(dt) {
  if (restartHeld !== null && (restartHeld += dt) >= RESTART_HOLD) {
    if (session.role === 'solo') restartLevel();
    else { restartHeld = null; sync.voteRestart(); }
  }
  if (session.role === 'guest') return;
  if (levels.index !== voteLevel) { voteLevel = levels.index; vote.clear(); }
  if (vote.update(dt, playerIds())) restartLevel();
}

const playerIds = () => (session.role === 'solo' ? [actors.self] : session.players.map((p) => p.id));

// The restart gives each torch back to whoever held it when the level began: one who left or fell
// would carry it unseen until it burns out, so it is planted behind the wagon instead.
function restartLevel() {
  vote.clear();
  restartHeld = null;
  levels.start(levels.index, true);
  const { x, z } = wagon.root.position, yaw = wagon.state.yaw;
  const behind = { x: x - Math.sin(yaw) * 2, z: z - Math.cos(yaw) * 2 };
  for (const id of fire.holders()) if (!actors.get(id) || !health.alive(id)) fire.releaseActor(id, behind);
}

// The load follows the farmers who can help: not the fallen, nor a bot told to wait or follow.
function updateFarmers() {
  const n = playerIds().filter((id) => health.alive(id)).length + (sync.botActive && bot.helps ? 1 : 0);
  if (n === hudState.farmers) return;
  hudState.farmers = n;
  // A guest's wagon takes its load from the host's snapshot.
  if (session.role !== 'guest') wagon.setFarmers(n);
}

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
  workshopScreen.update(dt);
  sync.pullRope();
  if (lobby.open) lobbyView.update(dt);
  botCharacter.root.visible = sync.botActive;
  if (sync.botActive) bot.update(dt);
  wagon.update(dt);
  rope.update();
  chock.update();
  workshop.update(dt);
  pickups.update(dt);
  milk.update(dt);
  fire.update(dt, uniforms.uTime.value, player.position, dayNight.night);
  bridge.update(dt, (id) => actors.get(id)?.position);
  levels.update(dt);
  wolves.update(dt, session.role !== 'guest');
  updateHowls(dt);
  updateHealth(dt);
  updateRestart(dt);
  updateFarmers();
  sync.update(dt);
  hud.update(dt, hudState);

  uniforms.uPlayer.value.copy(player.position);
  uniforms.uWagon.value.copy(wagon.root.position);
  wagonDust.update(dt, wagon);
  // A bump shakes the view of whoever is near the wagon, less with distance.
  player.shake(wagon.jolt * 0.8 * (1 - THREE.MathUtils.smoothstep(player.position.distanceTo(wagon.root.position), 2.5, 9)));
  // The flag is won: a wide look at the way ahead until the next level starts.
  const won = levels.run.done && !levels.last;
  player.setReveal(won ? wagon.root.position : null, won ? goals[levels.index + 1].center : null);
  herd.forEach((c) => c.update(dt, player.position, herd));
  syncObstacles();

  const lightDir = dayNight.update(dt, shadeAt(player.position.x, player.position.z), levels.def.mood);
  lighting.update(lightDir, camera.position);
  world.parts.terrain.userData.sun.set(lightDir.x, lightDir.z).normalize();
  compass.update();
  world.update(dt, camera, player.position);
  updateFurDetail(camera.position, furLayers, playerIds().length);
  setChill(Math.max(levels.def.mood?.chill ?? 0, dayNight.night * 0.6));
}
// ?debug: where a frame's time goes, averaged by the HUD: the game's own step, then handing the scene to
// the graphics card (what the card does with it afterwards is not in there).
const perf = { step: 0, draw: 0, calls: 0, triangles: 0 };
renderer.info.autoReset = false;
renderer.setAnimationLoop(() => {
  const t0 = performance.now();
  frame(Math.min(clock.getDelta(), 0.05));
  const t1 = performance.now();
  renderer.info.reset();
  post.render(dayNight.night);
  perf.step += t1 - t0;
  perf.draw += performance.now() - t1;
  perf.calls = renderer.info.render.calls;
  perf.triangles = renderer.info.render.triangles;
});

// Debug handle for the console and the screenshot scripts.
if (import.meta.env.DEV || debug) {
  window.game = { workshopScreen, health, rescue, vote, wolves, step: (dt) => frame(dt), interactions, actors, session, sync, remote, ...world, SKINS, bridge, goals, fire, store, packs, pickups, workshop, dayNight, gloomAt, milk, chock, levels, startLevel: levels.start, bot, rope, wagon, character, uniforms, player, camera, scene, herd, renderer, heightAt, world };
}

// ?debug, in the console: game.census() lists what the scene is made of, heaviest first, to see where the
// draw calls and triangles go. Counts everything visible in the scene, in view or not.
if (window.game) window.game.census = () => {
  const names = new Map();
  const tag = (v, name) => {
    const o = v?.isObject3D ? v : v?.group?.isObject3D ? v.group : v?.root?.isObject3D ? v.root : null;
    if (o && !names.has(o)) names.set(o, name);
  };
  for (const [k, v] of Object.entries({ ...world.parts, ...world, wagon, player: character, bot: botCharacter })) tag(v, k);
  herd.forEach((c) => tag(c, 'cows'));
  const rows = {};
  scene.traverse((o) => {
    if (!o.geometry) return;
    let label = null, shown = true;
    for (let p = o; p && p !== scene; p = p.parent) {
      shown &&= p.visible;
      label ??= names.get(p);
      if (p.parent === scene) label ??= `#${scene.children.indexOf(p)} ${p.name || p.type}`;
    }
    if (!shown) return;
    const g = o.geometry, corners = (g.index ?? g.attributes.position).count;
    const copies = o.isInstancedMesh ? o.count : Number.isFinite(g.instanceCount) ? g.instanceCount : 1;
    const row = rows[label] ??= { objects: 0, shadowCasters: 0, kTriangles: 0 };
    row.objects++;
    if (o.castShadow) row.shadowCasters++;
    row.kTriangles += (corners / 3) * copies / 1000;
  });
  const sorted = Object.fromEntries(Object.entries(rows).sort((a, b) => b[1].kTriangles - a[1].kTriangles).map(([k, r]) => [k, { ...r, kTriangles: Math.round(r.kTriangles) }]));
  console.table(sorted);
  return sorted;
};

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
