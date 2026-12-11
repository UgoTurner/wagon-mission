import * as THREE from 'three';
import { MATERIALS, UPGRADES } from '../game/catalog.js';
import { groundHeight } from '../world/geography.js';

const escape = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Three-quarter view from in front of the wagon and to its right, a little above it.
const VIEW = { ahead: 4.6, right: 3.4, up: 2.6, lookUp: 0.7 };
// Same clearance as the player's own camera.
const ABOVE_GROUND = 0.35;

export const canOpen = (player, workshop) => player.controls.isLocked && !player.dead && !player.grip && workshop.near(player.position);

// Where the camera stands to show the wagon at p (facing yaw), kept above the ground on a slope.
export function workshopEye(p, yaw, groundAt = groundHeight, out = new THREE.Vector3()) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const x = p.x + fx * VIEW.ahead - fz * VIEW.right, z = p.z + fz * VIEW.ahead + fx * VIEW.right;
  return out.set(x, Math.max(p.y + VIEW.up, groundAt(x, z) + ABOVE_GROUND), z);
}

const chip = (kind, text, cls = '') => `<span class="chip ${cls}">${MATERIALS[kind].icon}<b>${text}</b>${escape(MATERIALS[kind].name)}</span>`;

// One upgrade's card. key: the digit that crafts it. busy: this farmer is crafting another one. The bar's width is set apart (see update), so the
// card is not rebuilt at every frame of a craft.
function offerHtml(o, key, nameOf, busy) {
  const up = UPGRADES[o.id];
  const crafting = o.progress !== null;
  const underway = o.others.length + (crafting ? 1 : 0);
  const pips = Array.from({ length: o.max }, (_, k) => `<i class="${k < o.level ? 'on' : k < o.level + underway ? 'busy' : ''}"></i>`).join('');
  const cost = o.cost.map((c) => chip(c.kind, `${Math.min(c.have, c.need)}/${c.need}`, c.have >= c.need ? 'ok' : 'short')).join('');
  const missing = o.cost.filter((c) => c.have < c.need).map((c) => `${c.need - c.have} ${escape(c.name.toLowerCase())}`);
  let action, note = '';
  if (crafting) action = `<button class="ghost" data-cancel><kbd>${key}</kbd>Cancel</button>`;
  else if (o.canMake) action = `<button data-upgrade="${escape(o.id)}"><kbd>${key}</kbd>Craft<small>${up.time} s</small></button>`;
  else {
    action = '<button disabled>Craft</button>';
    if (o.level + o.others.length >= o.max) note = 'A teammate is making the last one.';
    else if (missing.length) note = `Missing: ${missing.join(', ')}.`;
    else if (busy) note = 'One craft at a time: finish or cancel the other first.';
  }
  if (o.others.length) note += ` ${escape(o.others.map(nameOf).join(', '))} crafting…`;
  if (o.failed) note = o.failed === 'far' ? 'Too far from the wagon.' : 'A teammate used the materials first.';
  return `<div class="offer${crafting ? ' crafting' : o.canMake ? ' ready' : ''}">`
    + `<div class="icon">${up.icon}</div>`
    + `<div class="body"><div class="head"><b>${escape(o.name)}</b><span class="pips">${pips}</span><span class="level">${o.level}/${o.max} ${escape(o.done)}</span></div>`
    + `<div class="effect">${escape(up.effect)}</div><div class="cost">${cost}</div>${note.trim() ? `<div class="note${o.failed || missing.length ? ' warn' : ''}">${note.trim()}</div>` : ''}</div>`
    + `<div class="act">${action}</div>${crafting ? '<div class="bar"><div></div></div>' : ''}</div>`;
}

// The workshop screen: by the wagon, C frees the mouse, turns the camera on the wagon and lists what the
// team can make. The farmer stands still meanwhile (the player does not move while the mouse is free).
export function createWorkshopScreen({ workshop, sync, store, player, wagon, camera, actors, nameOf, overlay }) {
  const panel = document.getElementById('workshopHud');
  let isOpen = false, lastHtml = '';
  const target = new THREE.Vector3(), eye = new THREE.Vector3();

  function open() {
    if (isOpen || !canOpen(player, workshop)) return;
    // Before the unlock: the pause overlay is only for an unlock nobody asked for.
    isOpen = true;
    lastHtml = '';
    panel.style.display = 'block';
    document.exitPointerLock();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    panel.style.display = 'none';
    sync.cancelCraft();
    if (player.controls.isLocked) return;
    // The browser may refuse the lock right after an Escape: the overlay then waits for a click.
    overlay.classList.remove('hidden');
    player.controls.lock();
  }
  // Locked again by any other way: the farmer moves, so the screen goes.
  player.controls.addEventListener('lock', close);

  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyC') { if (isOpen) close(); else open(); } else if (e.code === 'Escape') close();
    else if (isOpen && /^Digit[1-9]$/.test(e.code)) {
      // The digit shown on a card crafts it, or cancels the craft under way there.
      const o = workshop.offers(actors.self)[e.code.slice(5) - 1];
      if (o?.progress != null) sync.cancelCraft(); else if (o?.canMake) sync.craft(o.id);
    }
  });
  // On press, not click: the panel is rebuilt as the bar fills, and a click needs the same button down and up.
  panel.addEventListener('pointerdown', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if ('close' in button.dataset) close();
    else if (button.dataset.upgrade) sync.craft(button.dataset.upgrade);
    else if ('cancel' in button.dataset) sync.cancelCraft();
  });

  function update(dt) {
    if (!isOpen) return;
    if (player.dead || !workshop.near(player.position)) { close(); return; }
    const p = wagon.root.position;
    camera.position.lerp(workshopEye(p, wagon.state.yaw, groundHeight, eye), 1 - Math.exp(-6 * dt));
    camera.lookAt(target.set(p.x, p.y + VIEW.lookUp, p.z));

    const list = workshop.offers(actors.self);
    const mine = list.find((o) => o.progress !== null);
    const offers = list.map((o, i) => offerHtml(o, i + 1, nameOf, !!mine)).join('') || '<div class="all-done"><b>✓</b>The wagon is fully upgraded.</div>';
    const held = store.materials();
    const stock = held.length ? held.map(({ kind, count }) => chip(kind, count)).join('') : '<span class="empty">empty: materials you pick up land here</span>';
    const html = '<div class="top"><div class="title">Wagon workshop</div><button class="close" data-close aria-label="Close"><kbd>C</kbd>Close</button></div>'
      + `${offers}<div class="stock"><span class="label">In the wagon</span>${stock}</div>`;
    if (html !== lastHtml) { lastHtml = html; panel.innerHTML = html; }
    const bar = panel.querySelector('.bar div');
    if (mine && bar) bar.style.width = `${(mine.progress * 100).toFixed(1)}%`;
  }

  return { open, close, update, get isOpen() { return isOpen; } };
}
