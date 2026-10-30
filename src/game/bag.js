export const TYRE_COST = { nails: 2, strips: 1 };
const KINDS = ['matches', 'nails', 'strips'];

// The team's shared bag: every player draws from the same counts.
export function createBag() {
  const counts = { matches: 0, nails: 0, strips: 0 };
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
  const snapshot = () => ({ ...counts });
  const applySnapshot = (s) => {
    for (const kind of KINDS) counts[kind] = Number.isInteger(s?.[kind]) && s[kind] >= 0 ? s[kind] : 0;
  };
  return { add, take, count, has, spend, snapshot, applySnapshot };
}
