import { BOT_ORDERS } from '../entities/bot.js';
import { MILK_BOOST } from '../items/milk.js';
import { PAR_TIMES, medalFor, nextMedal } from '../game/medals.js';

const $ = (id) => document.getElementById(id);
const clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const JAM_HINT = 'The wooden wheels jam on the stones: fit tyres (2 nails + 1 rubber strip per wheel)';
const MEDAL_NAMES = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };

// Writing the DOM every frame forces style recalcs even when nothing changed: only touch what did.
function cached(apply) {
  let last;
  return (value) => { if (value !== last) { last = value; apply(value); } };
}
const text = (el) => cached((v) => { el.textContent = v; });
const shown = (el, display = 'block') => cached((v) => { el.style.display = v ? display : 'none'; });

export function createHud() {
  const winEl = $('win');
  const ropeHud = $('ropeHud'), ropeFill = ropeHud.querySelector('.fill');
  const effortHud = $('effortHud'), effortFill = effortHud.querySelector('.fill');
  const ui = {
    goal: text($('goalHud')),
    hint: text($('hint')),
    fire: text($('fireHud')),
    milk: text($('milkHud')), milkShown: shown($('milkHud')),
    bot: text($('botHud')), botShown: shown($('botHud')),
    net: text($('netHud')), netShown: shown($('netHud')),
    clock: text($('clockHud')),
    win: shown(winEl), winTitle: text(winEl.querySelector('h2')), winNote: text(winEl.querySelector('.small')),
    winTime: text(winEl.querySelector('b')), winTimeShown: shown(winEl.querySelector('b').parentElement, ''),
    rope: shown(ropeHud, 'flex'), ropeFill: cached((v) => { ropeFill.style.width = v; }), ropeText: text(ropeHud.querySelector('b')),
    crosshair: shown($('crosshair')),
    effort: shown(effortHud, 'flex'), effortFill: cached((v) => { effortFill.style.width = v; }),
    effortSpent: cached((v) => { effortHud.classList.toggle('spent', v); }),
  };
  const fpsEl = $('fps');
  const botLabels = Object.fromEntries(Object.values(BOT_ORDERS).map((o) => [o.id, o.label]));
  let frames = 0, fpsTime = 0;

  function update(dt, { actors, interactions, sync, levels, wagon, farmers, bridge, fire, bag, milk, rope, bot, player, dayNight, pixelRatio }) {
    const { run, current } = levels;
    const pos = player.position;
    const me = actors.self;
    const timeText = clockText(run.time);
    const par = PAR_TIMES[levels.index];
    const next = nextMedal(run.time, par);
    const medalText = next ? `${MEDAL_NAMES[next.medal]} in ${clockText(Math.ceil(next.left))}` : 'no medal';
    const planksText = levels.index === 2 ? `  ·  bridge planks ${bridge.planksLaid}/2` : '';
    ui.goal(run.done ? '' : `Level ${levels.index + 1}  ·  Bring the wagon to the flag  ·  ${Math.max(0, Math.round(run.toGoal - current.arriveRadius))} m${planksText}  ·  ${timeText} (${medalText})  ·  wagon ${Math.round(wagon.state.mass)} kg for ${farmers} workers`);
    ui.win(run.done || wagon.falling);
    ui.winTimeShown(!wagon.falling);
    if (run.done) {
      ui.winTitle(levels.last ? 'All levels complete!' : `Level ${levels.index + 1} complete!`);
      ui.winTime(timeText);
      const medal = medalFor(run.time, par);
      const earned = medal ? `${MEDAL_NAMES[medal]} medal!` : `No medal (bronze under ${clockText(par.bronze)})`;
      ui.winNote(`${earned}  ·  ${levels.last ? 'R: replay this level' : 'A new flag is up further on…'}`);
    } else if (wagon.falling) {
      ui.winTitle('Splash! The wagon fell in the river');
      ui.winNote('Back to the start of the level…');
    }
    // An item hint the player is reading wins over the jam warning.
    ui.hint(player.controls.isLocked ? interactions.hint(me, pos) || (wagon.jammed ? JAM_HINT : '') : '');

    let fireText = '';
    const matches = bag.count('matches');
    if (matches > 0 || fire.boxTaken) fireText = `Matches ×${matches}`;
    const heldLife = fire.heldLife(me), mountedLife = fire.mountedLife();
    if (heldLife !== null) fireText += `${fireText && '  ·  '}Torch in hand ${clockText(heldLife)}`;
    if (mountedLife !== null) fireText += `${fireText && '  ·  '}Torch on the wagon ${clockText(mountedLife)}`;
    ui.fire(fireText);
    ui.milkShown(milk.boostLeft(me) > 0);
    if (milk.boostLeft(me) > 0) ui.milk(`Milk power ×${MILK_BOOST}  ·  ${Math.ceil(milk.boostLeft(me))} s`);
    ui.botShown(sync.botActive);
    ui.bot(`Bot · ${botLabels[bot.order]}`);
    ui.netShown(sync.status !== '');
    ui.net(sync.status);

    const left = rope.remaining(me);
    ui.rope(left !== null);
    if (left !== null) {
      ui.ropeFill(`${(left / rope.maxLength) * 100}%`);
      ui.ropeText(`${Math.round(left)} m`);
    }
    ui.effort(player.stamina < 1);
    ui.effortFill(`${Math.round(player.stamina * 100)}%`);
    ui.effortSpent(player.sprintSpent);
    ui.clock(`${dayNight.isNight ? '☾' : '☀'} ${dayNight.clock}`);
    ui.crosshair(player.firstPerson);

    frames++; fpsTime += dt;
    if (fpsTime > 0.5) { fpsEl.textContent = `${Math.round(frames / fpsTime)} fps · ${pixelRatio.toFixed(2)}x`; frames = 0; fpsTime = 0; }
  }

  function showFps(on) { fpsEl.style.display = on ? 'block' : 'none'; }

  return { update, showFps };
}
