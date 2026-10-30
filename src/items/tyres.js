import { TYRE_COST } from '../game/bag.js';

const REACH = 1.3;
const FIT_TIME = 3;
// The fitter must stay put: moving further than this from where they started cancels the fit.
const STAY = 1;
const flat = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);

// Fitting tyres on the wagon's wheels with the team's nails and rubber strips. The host owns the
// progress (E starts it, update() finishes it); guests only see it through the snapshot.
export function createTyres({ wagon, bag, actors }) {
  // actor id -> { wheel, t, x, z }
  const fits = new Map();
  let remote = false;

  const beingFitted = (wheel) => [...fits.values()].some((f) => f.wheel === wheel);
  // Nearest untyred wheel in reach that nobody is already fitting.
  function nearestWheel(p) {
    let best = -1, bestD = REACH;
    wagon.wheelPositions().forEach((w, i) => {
      const d = flat(p, w);
      if (!wagon.state.tyres[i] && !beingFitted(i) && d < bestD) { best = i; bestD = d; }
    });
    return best;
  }

  function use(actor, p) {
    if (fits.has(actor)) return true;
    const wheel = nearestWheel(p);
    if (wheel < 0 || !bag.has(TYRE_COST)) return false;
    fits.set(actor, { wheel, t: 0, x: p.x, z: p.z });
    return true;
  }

  function hint(actor, p) {
    if (fits.has(actor)) return 'Fitting the tyre…';
    if (nearestWheel(p) < 0) return '';
    if (bag.has(TYRE_COST)) return 'E: fit a tyre (2 nails + 1 rubber strip)';
    return `Tyre: 2 nails + 1 rubber strip needed (you have ${bag.count('nails')} nails, ${bag.count('strips')} strips)`;
  }

  function update(dt) {
    if (remote) return;
    for (const [actor, f] of fits) {
      const at = actors?.get(actor)?.position;
      if (!at || flat(at, f) > STAY || wagon.state.tyres[f.wheel]) { fits.delete(actor); continue; }
      f.t += dt;
      if (f.t < FIT_TIME) continue;
      fits.delete(actor);
      if (bag.spend(TYRE_COST)) wagon.fitTyre(f.wheel);
    }
  }

  const snapshot = () => ({ fits: [...fits].map(([actor, f]) => ({ actor, wheel: f.wheel, t: f.t })) });
  function applySnapshot(s) {
    fits.clear();
    if (!Array.isArray(s?.fits)) return;
    for (const f of s.fits) {
      if (typeof f?.actor === 'string' && Number.isInteger(f.wheel) && f.wheel >= 0 && f.wheel < 4 && Number.isFinite(f.t)) fits.set(f.actor, { wheel: f.wheel, t: f.t, x: 0, z: 0 });
    }
  }

  // A leaving guest stops fitting.
  const releaseActor = (id) => { fits.delete(id); };

  return {
    use, hint, update, snapshot, applySnapshot, releaseActor,
    fitting: (actor) => fits.has(actor),
    setRemote: (on) => { remote = on; },
  };
}
