import { UPGRADES } from '../game/catalog.js';

// Messages between the host and its guests. Everything received goes through validate(): a peer
// could send anything.
export const MSG = { HELLO: 'hello', WELCOME: 'welcome', REFUSED: 'refused', ROSTER: 'roster', POSE: 'pose', WORLD: 'world', PING: 'ping', ACT: 'act', VOTE: 'vote', CRAFT: 'craft' };

// No 0/O, 1/I/L: codes are read out loud across the office.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
export const MAX_NAME = 14;

export function makeCode(random = Math.random) {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return code;
}

export function normalizeCode(input) {
  if (typeof input !== 'string') return null;
  const code = input.trim().toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

// The page's address with the game's code, for the host to share: opening it joins that game.
export function inviteLink(code, href) {
  const url = new URL(href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('join', code);
  return url.href;
}
export const invitedCode = (search) => normalizeCode(new URLSearchParams(search).get('join') ?? undefined);

export const peerIdFor = (code) => `wagon-mission-${code.toUpperCase()}`;

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const str = (v, max = 64) => typeof v === 'string' && v.length <= max;
const obj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const POSES = [null, 'push', 'pull', 'rope', 'drink', 'crank'];
const WOLF_STATES = ['prowl', 'lunge', 'flee'];
const optional = (v, check) => v === undefined || check(v);
const bool = (v) => typeof v === 'boolean';

const anim = (a) => obj(a) && num(a.speed) && typeof a.grounded === 'boolean' && typeof a.sprint === 'boolean'
  && num(a.verticalSpeed) && POSES.includes(a.pose) && num(a.effort) && num(a.dir)
  && ['torch', 'axe', 'carry'].every((k) => optional(a[k], bool));
const grip = (g) => g === null || (obj(g) && (g.kind === 'push' || g.kind === 'pull') && (g.slot === 0 || g.slot === 1) && num(g.drive) && num(g.steer) && typeof g.sprint === 'boolean'
  && optional(g.power, (p) => num(p) && p >= 1 && p <= 2));
const haul = (h) => obj(h) && num(h.x) && num(h.y) && bool(h.sprint) && num(h.power) && h.power >= 1 && h.power <= 2;
const farmerPose = (m) => obj(m) && num(m.x) && num(m.y) && num(m.z) && num(m.facing) && anim(m.anim) && grip(m.grip)
  && optional(m.haul, haul);
const wagon = (w) => obj(w) && ['x', 'z', 'yaw', 'v', 'steer', 'bar', 'mass'].every((k) => num(w[k]))
  // An upgrade unknown here (a newer host) is skipped by the wagon, not a reason to drop the whole world.
  && optional(w.upgrades, (u) => obj(u) && Object.entries(u).every(([id, n]) => Number.isInteger(n) && n >= 0 && (!Object.hasOwn(UPGRADES, id) || n <= UPGRADES[id].max)))
  && optional(w.jam, bool)
  && (w.fall === null || (obj(w.fall) && num(w.fall.t) && num(w.fall.side)));
const health = (h) => obj(h) && Object.values(h).every((v) => num(v) && v >= 0 && v <= 100);
export const MAX_WOLVES = 8;
const wolf = (w) => obj(w) && num(w.x) && num(w.z) && num(w.yaw) && WOLF_STATES.includes(w.state);
const levels = (l) => obj(l) && Number.isInteger(l.index) && num(l.time) && num(l.advanceIn) && typeof l.started === 'boolean' && typeof l.done === 'boolean';
const player = (p) => obj(p) && str(p.id) && str(p.name, MAX_NAME) && str(p.skin) && typeof p.host === 'boolean';

const CHECKS = {
  [MSG.HELLO]: (m) => str(m.name, MAX_NAME) && str(m.skin),
  [MSG.WELCOME]: (m) => str(m.id) && obj(m.snapshot),
  [MSG.REFUSED]: (m) => str(m.reason, 200),
  [MSG.ROSTER]: (m) => Array.isArray(m.players) && m.players.every(player),
  [MSG.POSE]: farmerPose,
  [MSG.PING]: () => true,
  // A guest's R: yes to restarting the level.
  [MSG.VOTE]: () => true,
  // A guest's workshop: start crafting an upgrade, or stop.
  [MSG.CRAFT]: (m) => (m.cancel === undefined ? Object.hasOwn(UPGRADES, m.upgrade) : m.cancel === true),
  // key: 0 or absent for E, 1..5 for a bag key, 6 for G (plant the torch).
  [MSG.ACT]: (m) => num(m.x) && num(m.y) && num(m.z) && num(m.facing) && optional(m.key, (k) => Number.isInteger(k) && k >= 0 && k <= 6),
  [MSG.WORLD]: (m) => num(m.t) && wagon(m.wagon) && levels(m.levels) && num(m.clock)
    && Array.isArray(m.farmers) && m.farmers.every((f) => str(f.id) && farmerPose(f))
    && optional(m.items, obj) && optional(m.health, health) && optional(m.wolves, (w) => Array.isArray(w) && w.length <= MAX_WOLVES && w.every(wolf)),
};

export function validate(msg) {
  return obj(msg) && Object.hasOwn(CHECKS, msg.type) && CHECKS[msg.type](msg);
}
