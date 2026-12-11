import { BOT_ORDERS } from '../entities/bot.js';
import { MILK_BOOST } from '../items/milk.js';
import { medalFor, nextMedal } from '../game/medals.js';
import { MATERIALS } from '../game/catalog.js';
import { votesNeeded } from '../game/vote.js';
import { canOpen } from './workshop.js';

const $ = (id) => document.getElementById(id);
const clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const JAM_HINT = 'Wooden wheels get stuck on rocks: fit tires at the wagon workshop (C)';
const JAM_HINT_RANGE = 6;
// The tied rope does nothing by itself, and nothing is offered next to the wagon: say where to take it.
const ROPE_HINT = 'Rope tied. Walk uphill with it: loop it around a tree (2× pull), or set up the winch anywhere (1.25× pull, the wagon can’t roll back)';
const MEDAL_NAMES = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };
const MEDAL_WON = { gold: 'Gold medal!', silver: 'Silver medal!', bronze: 'Bronze medal!' };

// Writing the DOM every frame forces style recalcs even when nothing changed: only touch what did.
function cached(apply) {
  let last;
  return (value) => { if (value !== last) { last = value; apply(value); } };
}
const text = (el) => cached((v) => { el.textContent = v; });

const HAND_NAMES = { torch: 'Torch', axe: 'Axe', plank: 'Plank' };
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
    materials: cached((v) => { $('cartMaterials').innerHTML = v; }),
    cart: shown($('cartHud')),
    milk: text($('milkHud')), milkShown: shown($('milkHud')),
    bot: text($('botHud')), botShown: shown($('botHud')),
    net: text($('netHud')), netShown: shown($('netHud')),
    clock: text($('clockHud')),
    win: shown(winEl), winTitle: text(winEl.querySelector('h2')), winNote: text(winEl.querySelector('.small')),
    winTime: text(winEl.querySelector('b')), winTimeShown: shown(winEl.querySelector('b').parentElement, ''),
    health: shown(healthHud, 'flex'), healthFill: cached((v) => { healthFill.style.width = v; }),
    death: text($('deathHud')),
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

  function update(dt, { restartHeld, vote, rescue, nameOf, players, health, actors, interactions, sync, workshop, levels, wagon, farmers, bridge, fire, store, packs, pickups, milk, rope, chock, bot, player, dayNight, pixelRatio, perf }) {
    const { run, current } = levels;
    const pos = player.position;
    const me = actors.self;
    const timeText = clockText(run.time);
    const { par, status, wolves } = levels.def;
    const next = nextMedal(run.time, par);
    const medalText = next ? `${MEDAL_NAMES[next.medal]}: ${clockText(Math.ceil(next.left))} left` : 'no medal';
    ui.goal(run.done ? '' : `Level ${levels.index + 1}  ·  Bring the wagon to the flag  ·  ${Math.max(0, Math.round(run.toGoal - current.arriveRadius))} m${status ? `  ·  ${status({ bridge })}` : ''}  ·  ${timeText} (${medalText})  ·  wagon ${Math.round(wagon.state.mass)} kg for ${farmers} farmer${farmers > 1 ? 's' : ''}`);
    ui.win(run.done || wagon.falling);
    ui.winTimeShown(!wagon.falling);
    if (run.done) {
      ui.winTitle(levels.last ? 'All levels complete!' : `Level ${levels.index + 1} complete!`);
      ui.winTime(timeText);
      const medal = medalFor(run.time, par);
      const earned = medal ? MEDAL_WON[medal] : `No medal (bronze under ${clockText(par.bronze)})`;
      const left = Object.entries(pickups.leftBehind(levels.index)).map(([kind, n]) => `${n} ${MATERIALS[kind].name.toLowerCase()}`).join(', ');
      // The upgrades need every material of the journey: say so while walking back is still short.
      const then = levels.last ? 'Hold R to replay this level' : left ? `Left behind: ${left}. The wagon upgrades need them all` : 'A new flag awaits further on…';
      ui.winNote(`${earned}  ·  ${then}`);
    } else if (wagon.falling) {
      ui.winTitle('Splash! The wagon fell into the river');
      ui.winNote(levels.fallsToBank ? 'Hauling it back onto the bank…' : 'Restarting the level…');
    }
    const nearWagon = Math.hypot(pos.x - wagon.root.position.x, pos.z - wagon.root.position.z) < JAM_HINT_RANGE;
    const locked = player.controls.isLocked;
    const { lines, busy, hand, drink } = interactions.actions(me, pos);
    const here = busy ? [{ text: busy }] : [...lines];
    if (!busy && player.canGrip) here.push({ key: 'F', text: 'grab the wagon' });
    if (!busy && canOpen(player, workshop) && store.materials().length) here.push({ key: 'C', text: 'wagon workshop' });
    // The torch is the only thing G puts down. At the wagon it is the way to free the hands, so it is said here and
    // not only in the bag. A second torch can only be swapped with the wagon's, never set on it.
    const torch = hand === 'torch';
    const spareTorch = torch && fire.mountedLife() !== null && nearWagon;
    if (!busy && torch && (player.gripBlocked || spareTorch)) here.push({ key: 'G', text: player.gripBlocked ? 'plant the torch to grab the wagon' : 'plant the torch' });
    // The jam warning only concerns someone near the wagon with nothing else to read.
    if (!here.length && wagon.jammed && nearWagon) here.push({ text: JAM_HINT });
    if (!here.length && rope.state === 'tied' && rope.holder === me) here.push({ text: ROPE_HINT });
    ui.hint(locked ? linesHtml(here) : '');
    // The torch can be planted and the milk drunk anywhere: said in the bag, not in the way.
    ui.acts(locked ? linesHtml([...(torch ? [{ key: 'G', text: 'plant the torch' }] : []), ...(drink ? [{ key: '5', text: 'drink the milk' }] : [])]) : '');
    const ready = new Set(locked ? lines.flatMap(({ key }) => ({ 1: ['matches'], 3: ['rope'], 4: ['chock'] })[key] ?? []) : []);
    for (const [kind, slot] of Object.entries({ matches: matchesSlot, ...heldSlots })) slot.ready(ready.has(kind));

    const matches = packs.count(me, 'matches'), materials = store.materials();
    const ropeLeft = rope.remaining(me);
    const held = { hand: !!hand, rope: ropeLeft !== null, chock: chock.carried(me), milk: milk.carried(me) };
    ui.hand(hand ?? '');
    heldSlots.hand.label(hand ? HAND_NAMES[hand] : 'Hands free');
    const anyBag = matches > 0 || fire.boxTaken || wolves || Object.values(held).some(Boolean);
    ui.bag(anyBag);
    heldSlots.rope.count(ropeLeft !== null ? `${Math.round(ropeLeft)} m` : '0');
    heldSlots.chock.count(held.chock ? '1' : '0');
    heldSlots.milk.count(held.milk ? '1' : '0');
    for (const kind in held) heldSlots[kind].empty(!held[kind]);
    ui.materials(materialsHtml(materials));
    ui.cart(materials.length > 0);
    matchesShown(matches > 0);
    matchesSlot.count(String(matches));
    let fireText = '';
    const heldLife = fire.heldLife(me), mountedLife = fire.mountedLife();
    if (heldLife !== null) fireText += `${fireText && '  ·  '}Torch in hand ${clockText(heldLife)}`;
    if (mountedLife !== null) fireText += `${fireText && '  ·  '}Torch on the wagon ${clockText(mountedLife)}`;
    ui.fire(fireText);
    ui.milkShown(milk.boostLeft(me) > 0);
    if (milk.boostLeft(me) > 0) ui.milk(`Milk boost ×${MILK_BOOST}  ·  ${Math.ceil(milk.boostLeft(me))} s`);
    ui.botShown(sync.botActive);
    ui.bot(`Bot (Tab) · ${botLabels[bot.order]}`);
    ui.netShown(sync.status !== '');
    ui.net(sync.status);

    const hp = health.get(me);
    ui.health(hp < 100 || !!wolves);
    ui.healthFill(`${hp}%`);
    const down = hp > 0 ? null : rescue.state(me);
    ui.death(!down ? '' : down.by ? `${nameOf(down.by)} is reviving you…`
      : `Caught by the wolves… respawning near the wagon in ${Math.max(1, Math.ceil(down.wait))} s · a teammate can revive you (E)`);
    ui.vote(voteText(restartHeld, vote, nameOf, me, players));
    ui.effort(player.stamina < 1);
    ui.effortFill(`${Math.round(player.stamina * 100)}%`);
    ui.effortSpent(player.sprintSpent);
    ui.clock(`${dayNight.isNight ? '☾' : '☀'} ${dayNight.clock}`);

    frames++; fpsTime += dt;
    if (fpsTime > 0.5) {
      fpsEl.textContent = `${Math.round(frames / fpsTime)} fps · ${pixelRatio.toFixed(2)}x · game ${(perf.step / frames).toFixed(1)} ms · draw ${(perf.draw / frames).toFixed(1)} ms · ${perf.calls} calls · ${Math.round(perf.triangles / 1000)}k tris`;
      frames = 0; fpsTime = 0; perf.step = perf.draw = 0;
    }
  }

  function voteText(held, vote, nameOf, me, players) {
    if (held !== null) return `Restart level… hold R  ${'▮'.repeat(Math.ceil(held * 5))}${'▯'.repeat(5 - Math.ceil(held * 5))}`;
    if (!vote.open) return '';
    const needed = votesNeeded(players.length), count = `${vote.yes.length}/${needed}`, left = `${Math.ceil(vote.left)} s`;
    if (!vote.yes.includes(me)) return `${nameOf(vote.yes[0])} wants to restart the level  ·  hold R to accept  ·  ${count} votes  ·  ${left}`;
    return `Restart level?  ${count} votes  ·  ${needed - vote.yes.length} more needed  ·  ${left}`;
  }

  function showFps(on) { fpsEl.style.display = on ? 'block' : 'none'; }

  return { update, showFps };
}
