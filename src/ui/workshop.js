import * as THREE from 'three';
import { MATERIALS } from '../game/catalog.js';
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

function offerHtml(o, nameOf) {
  const cost = o.cost.map((c) => `<span class="${c.have >= c.need ? 'ok' : 'short'}">${escape(c.name)} ${c.have}/${c.need}</span>`).join(' · ');
  let action = '';
  if (o.level >= o.max) action = '';
  else if (o.progress !== null) action = `<div class="bar"><div style="width:${Math.round(o.progress * 100)}%"></div></div><button data-cancel>Annuler</button>`;
  else if (o.canMake) action = `<button data-upgrade="${escape(o.id)}">Fabriquer</button>`;
  else if (o.others.length && o.level + o.others.length >= o.max) action = '<em>en cours par un coéquipier</em>';
  else action = '<em>il manque des matériaux</em>';
  const others = o.others.length ? `<div class="note">${escape(o.others.map(nameOf).join(', '))} fabrique…</div>` : '';
  const failed = o.failed ? `<div class="note">${o.failed === 'far' ? 'trop loin du chariot' : 'matériaux pris par un coéquipier'}</div>` : '';
  return `<div class="offer"><div class="head"><b>${escape(o.name)}</b> · ${o.level}/${o.max} ${escape(o.done)}</div>`
    + `${o.level < o.max ? `<div class="cost">${cost}</div>` : ''}<div class="act">${action}</div>${others}${failed}</div>`;
}

// The workshop screen: by the wagon, C frees the mouse, turns the camera on the wagon and lists what the
// team can make. The farmer stands still meanwhile (the player does not move while the mouse is free).
export function createWorkshopScreen({ workshop, sync, bag, player, wagon, camera, actors, nameOf, overlay }) {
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
  });
  // On press, not click: the panel is rebuilt as the bar fills, and a click needs the same button down and up.
  panel.addEventListener('pointerdown', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.upgrade) sync.craft(button.dataset.upgrade);
    else if ('cancel' in button.dataset) sync.cancelCraft();
  });

  function update(dt) {
    if (!isOpen) return;
    if (player.dead || !workshop.near(player.position)) { close(); return; }
    const p = wagon.root.position;
    camera.position.lerp(workshopEye(p, wagon.state.yaw, groundHeight, eye), 1 - Math.exp(-6 * dt));
    camera.lookAt(target.set(p.x, p.y + VIEW.lookUp, p.z));

    const offers = workshop.offers(actors.self).map((o) => offerHtml(o, nameOf)).join('');
    const held = bag.materials();
    const footer = held.length ? `Sac : ${held.map(({ kind, count }) => `${escape(MATERIALS[kind].name)} ${count}`).join(' · ')}` : 'Sac vide';
    const html = `<div class="title">Atelier du chariot</div>${offers}<div class="footer">${footer}</div><div class="keys">C ou Échap : fermer</div>`;
    if (html !== lastHtml) { lastHtml = html; panel.innerHTML = html; }
  }

  return { open, close, update, get isOpen() { return isOpen; } };
}
