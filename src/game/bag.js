import { MATERIALS } from './catalog.js';

// Counts of a fixed set of kinds. The wagon's store holds the materials, shared by the whole team;
// each farmer's own bag (see createPacks) holds their matches.
export function createBag(KINDS = ['matches', ...Object.keys(MATERIALS)]) {
  const counts = Object.fromEntries(KINDS.map((kind) => [kind, 0]));
  const count = (kind) => counts[kind] ?? 0;
  const add = (kind, n) => { if (kind in counts && Number.isInteger(n) && n > 0) counts[kind] += n; };
  const take = (kind, n) => {
    if (!(kind in counts) || !Number.isInteger(n) || n < 0 || counts[kind] < n) return false;
    counts[kind] -= n;
    return true;
  };
  const has = (costs) => Object.entries(costs).every(([kind, n]) => count(kind) >= n);
  const spend = (costs) => {
    if (!has(costs)) return false;
    for (const [kind, n] of Object.entries(costs)) counts[kind] -= n;
    return true;
  };
  const materials = () => Object.keys(MATERIALS).filter((kind) => counts[kind] > 0).map((kind) => ({ kind, count: counts[kind] }));
  const snapshot = () => Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));
  const applySnapshot = (s) => {
    for (const kind of KINDS) counts[kind] = Number.isInteger(s?.[kind]) && s[kind] >= 0 ? s[kind] : 0;
  };
  return { add, take, count, has, spend, materials, snapshot, applySnapshot };
}

// Every farmer's own bag, by actor id: what one picks up only they can use.
// start: what a new bag holds (debug fills them, since actor ids change when a game goes online).
export const PACK_KINDS = ['matches'];
export function createPacks(start = {}) {
  const packs = new Map();
  const of = (actor) => {
    if (!packs.has(actor)) {
      const bag = createBag(PACK_KINDS);
      for (const [kind, n] of Object.entries(start)) bag.add(kind, n);
      packs.set(actor, bag);
    }
    return packs.get(actor);
  };
  const snapshot = () => Object.fromEntries([...packs].map(([actor, b]) => [actor, b.snapshot()]).filter(([, s]) => Object.keys(s).length));
  const applySnapshot = (s) => {
    packs.clear();
    if (s && typeof s === 'object') for (const [actor, counts] of Object.entries(s)) of(actor).applySnapshot(counts);
  };
  return {
    count: (actor, kind) => of(actor).count(kind),
    add: (actor, kind, n) => of(actor).add(kind, n),
    take: (actor, kind, n) => of(actor).take(kind, n),
    snapshot, applySnapshot,
  };
}
