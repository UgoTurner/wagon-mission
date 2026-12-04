const MEDALS = ['gold', 'silver', 'bronze'];

// The best medal a time earns, or null.
export const medalFor = (time, par) => MEDALS.find((m) => time <= par[m]) ?? null;

// The best medal still within reach at this time and the time left for it, or null once bronze is gone.
export function nextMedal(time, par) {
  const m = medalFor(time, par);
  return m ? { medal: m, left: par[m] - time } : null;
}
