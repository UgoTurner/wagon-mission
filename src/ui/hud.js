import { BOT_ORDERS } from '../entities/bot.js';
import { MILK_BOOST } from '../items/milk.js';
import { medalFor, nextMedal } from '../game/medals.js';
import { MATERIALS } from '../game/catalog.js';
import { canOpen } from './workshop.js';

const $ = (id) => document.getElementById(id);
const clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const JAM_HINT = 'Les roues en bois se bloquent sur les cailloux : pose des pneus à l’atelier du chariot (C)';
const JAM_HINT_RANGE = 6;
const MEDAL_NAMES = { gold: 'Or', silver: 'Argent', bronze: 'Bronze' };
const MEDAL_WON = { gold: 'Médaille d’or !', silver: 'Médaille d’argent !', bronze: 'Médaille de bronze !' };

// Writing the DOM every frame forces style recalcs even when nothing changed: only touch what did.
function cached(apply) {
  let last;
  return (value) => { if (value !== last) { last = value; apply(value); } };
}
const text = (el) => cached((v) => { el.textContent = v; });

const HAND_NAMES = { torch: 'Torche', axe: 'Hache', plank: 'Planche' };
const DROP_TEXT = { torch: 'planter la torche', axe: 'poser la hache', plank: 'poser la planche', chock: 'poser la cale', milk: 'poser le lait' };
const escape = (t) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// One line per thing that can be done right here, each with its key; a line without a key only tells what is going on.
const linesHtml = (lines) => lines.map(({ key, text }) => (key ? `<div class="act"><kbd>${key}</kbd>${escape(text)}</div>` : `<div class="note">${escape(text)}</div>`)).join('');
const materialsHtml = (list) => list.map(({ kind, count }) => `<div class="slot" data-kind="${kind}">${MATERIALS[kind].icon}<b>${count}</b><span>${escape(MATERIALS[kind].name)}</span></div>`).join('');
const shown = (el, display = 'block') => cached((v) => { el.style.display = v ? display : 'none'; });

export function createHud() {
  const winEl = $('win');
  const healthHud = $('healthHud'), healthFill = healthHud.querySelector('.fill');
  const effortHud = $('effortHud'), effortFill = effortHud.querySelector('.fill');
  const ui = {
    goal: text($('goalHud')),
    vote: text($('voteHud')),
    hint: cached((v) => { $('hint').innerHTML = v; }),
    acts: cached((v) => { $('bagActs').innerHTML = v; }),
    hand: cached((v) => { $('bagHud').querySelector('[data-kind="hand"]').dataset.held = v; }),
    fire: text($('fireHud')),
    bag: shown($('bagHud')),
    materials: cached((v) => { $('bagMaterials').innerHTML = v; }),
    milk: text($('milkHud')), milkShown: shown($('milkHud')),
    bot: text($('botHud')), botShown: shown($('botHud')),
    net: text($('netHud')), netShown: shown($('netHud')),
    clock: text($('clockHud')),
    win: shown(winEl), winTitle: text(winEl.querySelector('h2')), winNote: text(winEl.querySelector('.small')),
    winTime: text(winEl.querySelector('b')), winTimeShown: shown(winEl.querySelector('b').parentElement, ''),
    health: shown(healthHud, 'flex'), healthFill: cached((v) => { healthFill.style.width = v; }),
    death: text($('deathHud')),
    crosshair: shown($('crosshair')),
    effort: shown(effortHud, 'flex'), effortFill: cached((v) => { effortFill.style.width = v; }),
    effortSpent: cached((v) => { effortHud.classList.toggle('spent', v); }),
  };
  const bagSlot = (kind) => {
    const el = $('bagHud').querySelector(`[data-kind="${kind}"]`);
    return {
      count: text(el.querySelector('b')),
      label: text(el.querySelector('span')),
      empty: cached((v) => { el.classList.toggle('empty', v); }),
      ready: cached((v) => { el.classList.toggle('ready', v); }),
    };
  };
  const matchesSlot = bagSlot('matches');
  const matchesShown = shown($('bagHud').querySelector('[data-kind="matches"]'), '');
  const heldSlots = { hand: bagSlot('hand'), rope: bagSlot('rope'), chock: bagSlot('chock'), milk: bagSlot('milk') };
  const fpsEl = $('fps');
  const botLabels = Object.fromEntries(BOT_ORDERS.map((o) => [o.id, o.label]));
  let frames = 0, fpsTime = 0;

  function update(dt, { restartHeld, vote, rescue, nameOf, players, health, actors, interactions, sync, workshop, levels, wagon, farmers, bridge, fire, bag, milk, rope, chock, bot, player, dayNight, pixelRatio }) {
    const { run, current } = levels;
    const pos = player.position;
    const me = actors.self;
    const timeText = clockText(run.time);
    const { par, status, wolves } = levels.def;
    const next = nextMedal(run.time, par);
    const medalText = next ? `${MEDAL_NAMES[next.medal]} dans ${clockText(Math.ceil(next.left))}` : 'pas de médaille';
    ui.goal(run.done ? '' : `Niveau ${levels.index + 1}  ·  Amène le chariot au drapeau  ·  ${Math.max(0, Math.round(run.toGoal - current.arriveRadius))} m${status ? `  ·  ${status({ bridge })}` : ''}  ·  ${timeText} (${medalText})  ·  chariot ${Math.round(wagon.state.mass)} kg pour ${farmers} fermiers`);
    ui.win(run.done || wagon.falling);
    ui.winTimeShown(!wagon.falling);
    if (run.done) {
      ui.winTitle(levels.last ? 'Tous les niveaux sont terminés !' : `Niveau ${levels.index + 1} terminé !`);
      ui.winTime(timeText);
      const medal = medalFor(run.time, par);
      const earned = medal ? MEDAL_WON[medal] : `Pas de médaille (bronze en moins de ${clockText(par.bronze)})`;
      ui.winNote(`${earned}  ·  ${levels.last ? 'Maintiens R : rejouer ce niveau' : 'Un nouveau drapeau t’attend plus loin…'}`);
    } else if (wagon.falling) {
      ui.winTitle('Plouf ! Le chariot est tombé dans la rivière');
      ui.winNote('Retour au début du niveau…');
    }
    const nearWagon = Math.hypot(pos.x - wagon.root.position.x, pos.z - wagon.root.position.z) < JAM_HINT_RANGE;
    const locked = player.controls.isLocked;
    const { lines, busy, hand, drop, drink } = interactions.actions(me, pos);
    const here = busy ? [{ text: busy }] : [...lines];
    if (!busy && player.canGrip) here.push({ key: 'F', text: 'attraper le chariot' });
    if (!busy && canOpen(player, workshop) && bag.materials().length) here.push({ key: 'C', text: 'atelier du chariot' });
    const dropText = drop === 'rope' ? (rope.holding(me) ? 'lâcher la corde' : 'poser la corde') : DROP_TEXT[drop === 'hand' ? hand : drop];
    // Full hands at the wagon: G is the way out, so it is said here and not only in the bag. A second torch can
    // only be swapped with the wagon's, never set on it.
    const spareTorch = hand === 'torch' && fire.mountedLife() !== null && nearWagon;
    const inTheWay = drop === 'hand' || (drop === 'rope' && rope.holding(me));
    if (!busy && inTheWay && (player.gripBlocked || spareTorch)) here.push({ key: 'G', text: player.gripBlocked ? `${dropText} pour attraper le chariot` : dropText });
    // The jam warning only concerns someone near the wagon with nothing else to read.
    if (!here.length && wagon.jammed && nearWagon) here.push({ text: JAM_HINT });
    ui.hint(locked ? linesHtml(here) : '');
    // What is carried can be put down or drunk anywhere: said in the bag, not in the way.
    ui.acts(locked ? linesHtml([...(drop ? [{ key: 'G', text: dropText }] : []), ...(drink ? [{ key: '5', text: 'boire le lait' }] : [])]) : '');
    const ready = new Set(locked ? lines.flatMap(({ key }) => ({ 1: ['matches'], 3: ['rope'], 4: ['chock'] })[key] ?? []) : []);
    for (const [kind, slot] of Object.entries({ matches: matchesSlot, ...heldSlots })) slot.ready(ready.has(kind));

    const matches = bag.count('matches'), materials = bag.materials();
    const ropeLeft = rope.remaining(me);
    const held = { hand: !!hand, rope: ropeLeft !== null, chock: chock.carried(me), milk: milk.carried(me) };
    ui.hand(hand ?? '');
    heldSlots.hand.label(hand ? HAND_NAMES[hand] : 'Mains libres');
    const anyBag = matches > 0 || materials.length > 0 || fire.boxTaken || wolves || Object.values(held).some(Boolean);
    ui.bag(anyBag);
    heldSlots.rope.count(ropeLeft !== null ? `${Math.round(ropeLeft)} m` : '0');
    heldSlots.chock.count(held.chock ? '1' : '0');
    heldSlots.milk.count(held.milk ? '1' : '0');
    for (const kind in held) heldSlots[kind].empty(!held[kind]);
    ui.materials(materialsHtml(materials));
    matchesShown(matches > 0);
    matchesSlot.count(String(matches));
    let fireText = '';
    const heldLife = fire.heldLife(me), mountedLife = fire.mountedLife();
    if (heldLife !== null) fireText += `${fireText && '  ·  '}Torche en main ${clockText(heldLife)}`;
    if (mountedLife !== null) fireText += `${fireText && '  ·  '}Torche sur le chariot ${clockText(mountedLife)}`;
    ui.fire(fireText);
    ui.milkShown(milk.boostLeft(me) > 0);
    if (milk.boostLeft(me) > 0) ui.milk(`Force du lait ×${String(MILK_BOOST).replace('.', ',')}  ·  ${Math.ceil(milk.boostLeft(me))} s`);
    ui.botShown(sync.botActive);
    ui.bot(`Bot (Tab) · ${botLabels[bot.order]}`);
    ui.netShown(sync.status !== '');
    ui.net(sync.status);

    const hp = health.get(me);
    ui.health(hp < 100 || !!wolves);
    ui.healthFill(`${hp}%`);
    const down = hp > 0 ? null : rescue.state(me);
    ui.death(!down ? '' : down.by ? `${nameOf(down.by)} te relève…`
      : `Attrapé par les loups… retour près du chariot dans ${Math.max(1, Math.ceil(down.wait))} s · un coéquipier peut te relever (E)`);
    ui.vote(voteText(restartHeld, vote, nameOf, me, players));
    ui.effort(player.stamina < 1);
    ui.effortFill(`${Math.round(player.stamina * 100)}%`);
    ui.effortSpent(player.sprintSpent);
    ui.clock(`${dayNight.isNight ? '☾' : '☀'} ${dayNight.clock}`);
    ui.crosshair(player.firstPerson);

    frames++; fpsTime += dt;
    if (fpsTime > 0.5) { fpsEl.textContent = `${Math.round(frames / fpsTime)} fps · ${pixelRatio.toFixed(2)}x`; frames = 0; fpsTime = 0; }
  }

  function voteText(held, vote, nameOf, me, players) {
    if (held !== null) return `Recommencer le niveau… maintiens R  ${'▮'.repeat(Math.ceil(held * 5))}${'▯'.repeat(5 - Math.ceil(held * 5))}`;
    if (!vote.open) return '';
    const count = `${vote.yes.length}/${players.length}`, left = `${Math.ceil(vote.left)} s`;
    if (!vote.yes.includes(me)) return `${nameOf(vote.yes[0])} propose de recommencer le niveau  ·  maintiens R pour accepter  ·  ${count}  ·  ${left}`;
    const waiting = players.filter((id) => !vote.yes.includes(id)).map(nameOf).join(', ');
    return `Recommencer le niveau ?  ${count} d’accord  ·  on attend ${waiting}  ·  ${left}`;
  }

  function showFps(on) { fpsEl.style.display = on ? 'block' : 'none'; }

  return { update, showFps };
}
