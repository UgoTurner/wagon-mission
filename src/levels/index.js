import oak from './1-oak.js';
import plateau from './2-plateau.js';
import river from './3-river.js';
import pass from './4-pass.js';
import { seg } from './route.js';

// The journey, in order. Each level starts where the flag of the one before stands.
//
// A level is a plain object:
// - flag(map): { center, from, fade }: where its flag stands, its arch open towards `from`; `fade` is
//   how far the flat pad under it blends into the slope. Read while the ground is shaped.
// - start(map): the wagon's pose { x, z, yaw } as the level starts.
// - afterFall(map): where the wagon is put back after falling into the river; the level's start by default.
// - route(map): the way to the flag, as segments; a straight line from the start by default.
// - par: target times in seconds { gold, silver, bronze }.
// - finds: the items scattered along the way, one entry per stretch: { seed, <kind>: count, route?,
//   fallbackNear?, swarm? }, kinds being the catalogue's materials, honey, box and branch.
// - branchesAlong: the fire's own branches are spread along this level's route.
// - milk(map): [{ x, z }]: where its cartons of milk lie, put back on each (re)start of the level.
// - mood: { light: [r, g, b], fog: [r, g, b], chill? }: this level's tint on the sunlight and on the air, so
//   each stage of the journey has its own light whatever the hour; chill (0..1): how cold the air is, for
//   the farmers' breath (the night's own cold by default).
// - wolves: the pack hunts here at night and in the gloom; health and bag always shown.
// - status(hud): extra text for the goal line.
// - enter(items, { restart }): on every (re)start of the level.
// `map` holds the landmarks ({ crossing, cartStart }) and, once known, `prev` (the flag before),
// `flag` (this level's flag) and `start`.
export const LEVELS = [oak, plateau, river, pass];

// Flag spots, chained: each flag knows the one before it.
export function flagSpots(landmarks) {
  const spots = [];
  for (const level of LEVELS) spots.push(level.flag({ ...landmarks, prev: spots.at(-1)?.center }));
  return spots;
}

// Everything the game needs per level once the world is built: start pose, routes, finds, milk.
export function layOut(landmarks, spots) {
  return LEVELS.map((def, i) => {
    const map = { ...landmarks, prev: spots[i - 1]?.center, flag: spots[i].center };
    map.start = def.start(map);
    const route = def.route?.(map) ?? [seg(map.start, map.flag)];
    return {
      def, start: map.start, afterFall: def.afterFall?.(map) ?? map.start, route,
      finds: (def.finds ?? []).map(({ route: own, ...find }) => ({ ...find, route: own?.(map) ?? route })),
      milk: def.milk?.(map) ?? [],
    };
  });
}
