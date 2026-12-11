import { heightAt } from '../world/geography.js';
import { createSplash } from '../fauna/fish.js';

// Levels: each starts where the wagon stands at the previous finish. A level's flag only appears once
// the level before is done. The clock starts when the wagon first moves.
// levels: [{ def, goal, start }], def from src/levels; items: what the levels' enter() hooks act on.
export function createLevels({ scene, levels, wagon, player, bot, items, cheerers, health, checkpoint, workshop, onStart }) {
  let index = 0;
  checkpoint?.enter(index);
  const run = { time: 0, started: false, done: false, advanceIn: 0, toGoal: Infinity };
  // A big splash for a wagon going into the river.
  const splash = createSplash();
  splash.group.scale.setScalar(3);
  scene.add(splash.group);
  let splashed = false;

  function show() {
    levels.forEach((l, i) => { l.goal.visible = i <= index; l.goal.active = i === index; });
  }

  function start(i, moveWagon) {
    const restart = i === index;
    // A new level brings the fallen back; restarting the same one does not (the wolves already got them).
    if (!restart) health?.reviveAll();
    checkpoint?.enter(i);
    workshop?.reset();
    index = i;
    Object.assign(run, { time: 0, started: false, done: false, advanceIn: 0 });
    show();
    // Items are never taken away when a level ends: whatever was left behind (rope, chock, matches,
    // branches, milk) stays where it is, so the farmers can walk back for it. Only (re)starting the
    // level an item belongs to puts it back (see each level's enter()).
    items.milk?.restock(i);
    levels[i].def.enter?.(items, { restart });
    splashed = false;
    if (moveWagon) toStart();
    onStart?.(i);
  }

  // Wagon to the level start (or to where the level puts it after a fall); the farmers just behind it.
  function toStart(s = levels[index].start) {
    wagon.teleport(s.x, s.z, s.yaw);
    const bx = s.x - Math.sin(s.yaw) * 2.6, bz = s.z - Math.cos(s.yaw) * 2.6;
    player.spawn(bx + Math.cos(s.yaw) * 0.8, bz - Math.sin(s.yaw) * 0.8, s.x, s.z, true);
    bot.position.set(bx - Math.cos(s.yaw) * 0.8, heightAt(bx, bz), bz + Math.sin(s.yaw) * 0.8);
  }

  // On a guest the host decides: finishes, restarts and the clock arrive through applySnapshot().
  let remote = false;
  function update(dt) {
    splash.update(dt);
    // Into the river: a splash as it hits the water, then the wagon back on the bank (the start of the
    // level unless it names a spot). Nothing else is undone (items, bridge work, the clock): the way to
    // do again is the price of the fall.
    if (wagon.falling) {
      if (!splashed && wagon.fallTime > 0.3) { splashed = true; splash.burst(wagon.root.position.x, wagon.root.position.z); }
      if (!remote && wagon.fallTime > 2.8) { splashed = false; toStart(levels[index].afterFall); }
    } else if (remote) splashed = false;
    const current = levels[index].goal;
    for (const l of levels) if (l.goal !== current) l.goal.update(dt, wagon.root.position);
    run.toGoal = current.update(dt, wagon.root.position);
    if (remote) return;
    if (!run.started && Math.abs(wagon.state.v) > 0.05) run.started = true;
    if (run.started && !run.done) run.time += dt;
    if (!run.done && run.toGoal < current.arriveRadius) {
      run.done = true;
      run.advanceIn = api.last ? 0 : 4;
      current.burst();
      cheerers.forEach((c) => c.cheer());
    }
    // After a short celebration the next flag goes up and the next level starts from here.
    if (run.advanceIn > 0) {
      run.advanceIn -= dt;
      if (run.advanceIn <= 0) start(index + 1, false);
    }
  }

  const snapshot = () => ({ index, time: run.time, started: run.started, done: run.done, advanceIn: run.advanceIn });
  function applySnapshot(s) {
    // The flag reached on the host: same celebration here.
    if (s.index === index && s.done && !run.done) {
      levels[index].goal.burst();
      cheerers.forEach((c) => c.cheer());
    }
    index = Math.max(0, Math.min(levels.length - 1, s.index));
    Object.assign(run, { time: s.time, started: s.started, done: s.done, advanceIn: s.advanceIn });
    show();
  }

  show();
  const api = {
    run, start, update, snapshot, applySnapshot, setRemote: (on) => { remote = on; },
    get index() { return index; },
    get current() { return levels[index].goal; },
    get def() { return levels[index].def; },
    get last() { return index === levels.length - 1; },
    get fallsToBank() { return !!levels[index].def.afterFall; },
    get count() { return levels.length; },
  };
  return api;
}
