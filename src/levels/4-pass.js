import { passX, PASS } from '../world/geography.js';
import { passLane } from '../world/pass.js';
import { facing, seg } from './route.js';

const stonesStart = () => ({ x: passLane(PASS.rocksFrom), z: PASS.rocksFrom });

// The stony stretch of the valley, in 8 m steps along the lane.
function stonesRoute() {
  const route = [];
  for (let z = PASS.rocksFrom, last = stonesStart(); z > PASS.rocksTo; z -= 8) {
    const next = { x: passLane(Math.max(z - 8, PASS.rocksTo)), z: Math.max(z - 8, PASS.rocksTo) };
    route.push(seg(last, next));
    last = next;
  }
  return route;
}

// Level 4: the long stony valley north, then the climb to the col between the two great peaks. Wolves.
// A stump just past the col's flag takes the rope round it, a pulley for the end of the climb.
export default {
  flag: () => ({ center: { x: passX(PASS.col), z: PASS.col }, from: { x: passX(PASS.col + 10), z: PASS.col + 10 }, fade: 12 }),
  start: ({ prev }) => facing(prev, stonesStart()),
  par: { gold: 240, silver: 330, bronze: 450 },
  // The pass is narrow: its finds may sit closer than 8 m to the way.
  finds: [
    { route: ({ start }) => [seg(start, stonesStart())], seed: 404, nails: 2, strips: 1, honey: 2, box: 1, branch: 5, fallbackNear: 3 },
    { route: stonesRoute, seed: 505, box: 1, branch: 3, fallbackNear: 3, swarm: true },
  ],
  // The longest push: one carton before the stones, one half way up them, a step off the lane.
  milk: ({ start }) => {
    const s = stonesStart(), z = (PASS.rocksFrom + PASS.rocksTo) / 2;
    return [{ x: 0.5 * start.x + 0.5 * s.x, z: 0.5 * start.z + 0.5 * s.z }, { x: passLane(z) + 1.5, z }];
  },
  wolves: true,
  // Cold mountain light.
  mood: { light: [0.9, 0.97, 1.1], fog: [0.92, 0.98, 1.08], chill: 1 },
};
