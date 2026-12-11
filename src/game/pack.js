// The wolf pack's rules, kept apart from the meshes and the steering so they can be tested.
// Seven wolves for a full game of ten: the pack keeps growing with the team.
export const PACK_MAX = 7;
export const FLEE_TIME = 6;
export const BITE_REACH = 1.5;
export const BITE_COOLDOWN = 1.5;
// How close a torch has to be to send a wolf running, by where it burns.
export const SCARE = { hand: 6, ground: 5, cart: 4 };
// A player with any torch this close is not worth a lunge.
const SAFE_NEAR_TORCH = 6;

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export const packSize = (players) => Math.min(PACK_MAX, 2 + Math.floor(players / 2));

// wolves: the level is one where the pack hunts.
export const wolvesActive = ({ wolves, night, gloom }) => !!wolves && (night > 0.5 || gloom > 0.5);

// Once the last flag is won the pack leaves: gloom is maxed at the col and would keep it hunting.
export const wantedPack = ({ alive, done, ...state }) => (alive > 0 && !done && wolvesActive(state) ? packSize(alive) : 0);

export const scared = (wolf, torches) => torches.some((t) => flat(wolf, t) < SCARE[t.where]);

// players: [{ id, x, z, alive }]. The one furthest from the others, among those away from any torch.
export function pickTarget(players, torches) {
  const alive = players.filter((p) => p.alive);
  let best = null, bestGap = -1;
  for (const p of alive) {
    if (torches.some((t) => flat(p, t) < SAFE_NEAR_TORCH)) continue;
    const gap = Math.min(Infinity, ...alive.filter((o) => o !== p).map((o) => flat(p, o)));
    if (gap > bestGap) { best = p.id; bestGap = gap; }
  }
  return best;
}

export const canBite = (wolf, player, now) => flat(wolf, player) <= BITE_REACH && now - (wolf.lastBite ?? -Infinity) >= BITE_COOLDOWN;
