import { MATERIALS } from './catalog.js';

const KINDS = ['matches', ...Object.keys(MATERIALS)];

// The team's shared bag: every player draws from the same counts.
export function createBag() {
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
