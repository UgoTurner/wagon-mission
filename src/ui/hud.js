import { BOT_ORDERS } from '../entities/bot.js';

const $ = (id) => document.getElementById(id);
const clockText = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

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
  const ui = {
    goal: text($('goalHud')),
    hint: text($('hint')),
    fire: text($('fireHud')),
    milk: text($('milkHud')), milkShown: shown($('milkHud')),
    bot: text($('botHud')),
    clock: text($('clockHud')),
    win: shown(winEl), winTitle: text(winEl.querySelector('h2')), winNote: text(winEl.querySelector('.small')),
    winTime: text(winEl.querySelector('b')), winTimeShown: shown(winEl.querySelector('b').parentElement, ''),
    rope: shown(ropeHud, 'flex'), ropeFill: cached((v) => { ropeFill.style.width = v; }), ropeText: text(ropeHud.querySelector('b')),
    crosshair: shown($('crosshair')),
  };
  const fpsEl = $('fps');
  const botLabels = Object.fromEntries(Object.values(BOT_ORDERS).map((o) => [o.id, o.label]));
  let frames = 0, fpsTime = 0;

  function update(dt, { levels, wagon, farmers, bridge, fire, milk, chock, rope, bot, player, dayNight, pixelRatio }) {
    const { run, current } = levels;
    const pos = player.position;
    const timeText = clockText(run.time);
    const planksText = levels.index === 2 ? `  ·  bridge planks ${bridge.planksLaid}/2` : '';
    ui.goal(run.done ? '' : `Level ${levels.index + 1}  ·  Bring the wagon to the flag  ·  ${Math.max(0, Math.round(run.toGoal - current.arriveRadius))} m${planksText}  ·  ${timeText}  ·  wagon ${Math.round(wagon.state.mass)} kg for ${farmers} workers`);
    ui.win(run.done || wagon.falling);
    ui.winTimeShown(!wagon.falling);
    if (run.done) {
      ui.winTitle(levels.last ? 'All levels complete!' : `Level ${levels.index + 1} complete!`);
      ui.winTime(timeText);
      ui.winNote(levels.last ? 'R: replay this level' : 'A new flag is up further on…');
    } else if (wagon.falling) {
      ui.winTitle('Splash! The wagon fell in the river');
      ui.winNote('Back to the start of the level…');
    }
    ui.hint(player.controls.isLocked ? bridge.hint(pos) || fire.hint(pos) || milk.hint(pos) || chock.hint(pos) || rope.hint(pos) || milk.idleHint || fire.idleHint(pos) : '');

    let fireText = '';
    if (fire.matches !== null) fireText = `Matches ×${fire.matches}`;
    if (fire.heldLife !== null) fireText += `${fireText && '  ·  '}Torch in hand ${clockText(fire.heldLife)}`;
    if (fire.mountedLife !== null) fireText += `${fireText && '  ·  '}Torch on the wagon ${clockText(fire.mountedLife)}`;
    ui.fire(fireText);
    ui.milkShown(milk.boostLeft > 0);
    if (milk.boostLeft > 0) ui.milk(`Milk power ×1.6  ·  ${Math.ceil(milk.boostLeft)} s`);
    ui.bot(`Bot · ${botLabels[bot.order]}`);

    const left = rope.remaining;
    ui.rope(left !== null);
    if (left !== null) {
      ui.ropeFill(`${(left / rope.maxLength) * 100}%`);
      ui.ropeText(`${Math.round(left)} m`);
    }
    ui.clock(`${dayNight.isNight ? '☾' : '☀'} ${dayNight.clock}`);
    ui.crosshair(player.firstPerson);

    frames++; fpsTime += dt;
    if (fpsTime > 0.5) { fpsEl.textContent = `${Math.round(frames / fpsTime)} fps · ${pixelRatio.toFixed(2)}x`; frames = 0; fpsTime = 0; }
  }

  function showFps(on) { fpsEl.style.display = on ? 'block' : 'none'; }

  return { update, showFps };
}
