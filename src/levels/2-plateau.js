import { facing } from './route.js';

// Level 2: north across the plateau, to its far edge above the river.
export default {
  // A steep plateau edge: the long fade keeps the pad from cutting a step into it.
  flag: ({ crossing, prev }) => ({ center: crossing.toWorld(crossing.JETTY_END + 30, 6), from: prev, fade: 20 }),
  start: ({ prev, flag }) => facing(prev, flag),
  par: { gold: 120, silver: 180, bronze: 270 },
  finds: [{ seed: 202, nails: 2, strips: 1, honey: 2, box: 2, flashlight: 1 }],
  branchesAlong: true,
  // Clear, bright air up on the plateau.
  mood: { light: [1.0, 1.0, 1.0], fog: [0.95, 1.0, 1.06] },
  // A carton of milk half way along.
  milk: ({ prev, flag }) => [{ x: 0.55 * prev.x + 0.45 * flag.x, z: 0.55 * prev.z + 0.45 * flag.z }],
};
