const MAX_ENTRIES = 32;

// Snapshots from the network, played back a little in the past so there is nearly always one on
// each side of the moment shown: smooth motion despite uneven arrival.
export function createBuffer({ delay = 0.1, staleAfter = 2 } = {}) {
  const entries = [];

  function push(t, state) {
    let i = entries.length;
    while (i > 0 && entries[i - 1].t > t) i--;
    entries.splice(i, 0, { t, state });
    if (entries.length > MAX_ENTRIES) entries.shift();
  }

  function sample(now) {
    if (!entries.length) return null;
    const at = now - delay;
    const first = entries[0], last = entries[entries.length - 1];
    if (at <= first.t) return { a: first, b: first, k: 0 };
    if (at >= last.t) return { a: last, b: last, k: 0 };
    let i = entries.length - 1;
    while (entries[i - 1].t > at) i--;
    const a = entries[i - 1], b = entries[i];
    return { a, b, k: (at - a.t) / (b.t - a.t) };
  }

  const stale = (now) => !entries.length || now - entries[entries.length - 1].t > staleAfter;

  return { push, sample, stale, clear: () => { entries.length = 0; }, get size() { return entries.length; } };
}

export function lerpAngle(a, b, k) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * k;
}
