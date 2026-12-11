// The E key, the bag keys and G, the same chains for every player: the host runs them for its own farmer
// and for each guest's forwarded press. pickups and workshop are optional.
export const BAG_KEYS = { 1: 'matches', 3: 'rope', 4: 'chock', 5: 'milk' };
// G, sent as key 6: plant the torch in the ground. Nothing else can be put down.
export const PLANT_KEY = 6;

const KEYED = /^[E1-5]: (.*)$/s;

export function createInteractions({ bridge, fire, milk, chock, rope, pickups, rescue, workshop }) {
  const items = [bridge, fire, milk, chock, rope, pickups, rescue, workshop];
  // Hands full of axe or plank: no torch, rope or drink.
  const free = (actor) => !bridge?.busy(actor);
  const ropeOnGround = () => !rope || rope.state === 'ground';

  // Bag key n: use that item from the bag. Shortcuts for when E is taken by something else at the same place.
  const BAG = {
    matches: (actor, pos) => free(actor) && fire?.light(actor, pos),
    rope: (actor, pos) => free(actor) && !ropeOnGround() && rope.interact(actor, pos, true),
    chock: (actor, pos) => chock?.carried(actor) && chock.interact(actor, pos),
    milk: (actor) => free(actor) && milk?.drink(actor),
  };

  const ropeHeld = (actor) => !!rope && rope.state !== 'ground' && rope.holder === actor;

  // E: a fallen teammate first, then pickups, then the axe and planks, the torch on the wagon or in the ground, pick up the milk,
  // the rope (or tie, wind and untie the one in hand) and the chock (or wedge the one in hand), take the wagon's torch,
  // light a branch. Nothing happens that actions() does not announce.
  function use(actor, pos, facing, key = 0) {
    if (key === PLANT_KEY) return !!fire?.plant(actor, pos, facing);
    if (key) return !!BAG[BAG_KEYS[key]]?.(actor, pos);
    return !!(rescue?.interact(actor, pos) || pickups?.take(actor, pos)
      || bridge?.interact(actor, pos, facing) || (free(actor) && fire?.interact(actor, pos)) || milk?.pickUp(actor, pos)
      || ((ropeOnGround() || free(actor)) && rope?.interact(actor, pos)) || chock?.interact(actor, pos)
      || (free(actor) && fire?.takeBack(actor, pos)) || BAG.matches(actor, pos));
  }

  // What can be done right here, for the HUD. Only what a key press would really do: nothing about what is missing.
  // - lines: [{ key, text }], E first (same order and gates as use()), then the bag items that could also be used here;
  // - busy: a rescue under way;
  // - hand: what both hands carry ('torch', 'axe', 'plank') or null;
  // - drink: the milk can be drunk (bag key 5).
  function actions(actor, pos) {
    const isFree = free(actor);
    const torch = !!fire?.holding?.(actor);
    const hand = torch ? 'torch' : isFree ? null : bridge.holdingAxe?.(actor) ? 'axe' : 'plank';
    const held = { rope: ropeHeld(actor), chock: !!chock?.carried(actor) };
    const mount = torch && fire.handHint?.(actor, pos);
    // [bag key that does the same, hint], in the order E tries them.
    const chain = [
      [null, rescue?.hint(actor, pos)], [null, pickups?.hint(actor, pos)], [null, bridge?.hint(actor, pos)],
      [null, isFree && (mount || fire?.hint(actor, pos))], [null, milk?.hint(actor, pos)],
      [held.rope && isFree ? '3' : null, (ropeOnGround() || isFree) && rope?.hint(actor, pos)],
      [held.chock ? '4' : null, chock?.hint(actor, pos)],
      [null, isFree && fire?.takeBackHint?.(actor, pos)],
      ['1', isFree && fire?.lightHint(actor, pos)],
    ];
    const lines = [];
    for (const [key, hint] of chain) {
      const text = KEYED.exec(hint || '')?.[1];
      if (!text) continue;
      if (!lines.length) lines.push({ key: 'E', text });
      else if (key) lines.push({ key, text });
    }
    const helping = rescue?.hint(actor, pos);
    const busy = (helping && !KEYED.test(helping) && helping) || '';
    return { lines, busy, hand, drink: isFree && !!milk?.idleHint(actor) };
  }

  // A player left: whatever they held lies where they stood.
  function releaseActor(id, pos) {
    for (const item of items) item?.releaseActor?.(id, pos);
  }

  return { use, actions, releaseActor };
}
