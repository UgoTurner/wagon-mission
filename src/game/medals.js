// Target times for each level, in seconds, best first. A first guess from the route lengths and the
// puzzles: tune them from real play.
export const PAR_TIMES = [
  { gold: 90, silver: 150, bronze: 240 },
  { gold: 120, silver: 180, bronze: 270 },
  { gold: 180, silver: 270, bronze: 390 },
  { gold: 240, silver: 330, bronze: 450 },
];

const MEDALS = ['gold', 'silver', 'bronze'];

// The best medal a time earns, or null.
export const medalFor = (time, par) => MEDALS.find((m) => time <= par[m]) ?? null;

// The best medal still within reach at this time and the time left for it, or null once bronze is gone.
export function nextMedal(time, par) {
  const m = medalFor(time, par);
  return m ? { medal: m, left: par[m] - time } : null;
}
