// The E key, the bag keys and G, the same chains for every player: the host runs them for its own farmer
// and for each guest's forwarded press. pickups and workshop are optional.
export const BAG_KEYS = { 1: 'matches', 3: 'rope', 4: 'chock', 5: 'milk' };
// G, sent as key 6: put down the last thing picked up, for a teammate to take.
export const DROP_KEY = 6;

const KEYED = /^[E1-5] : (.*)$/s;
const CARRIED = ['hand', 'rope', 'chock', 'milk'];

export function createInteractions({ bridge, fire, milk, chock, rope, pickups, rescue, workshop }) {
  const items = [bridge, fire, milk, chock, rope, pickups, rescue, workshop];
  // Hands full of axe or plank: no torch, rope or drink.
  const free = (actor) => !bridge?.busy(actor);
  const ropeOnGround = () => !rope || rope.state === 'ground';

  // Bag key n: use that item from the bag. Shortcuts for when E is taken by something else at the same place.
  const BAG = {
    matches: (actor, pos) => free(actor) && fire?.light(actor, pos),
    rope: (actor, pos) => free(actor) && !ropeOnGround() && rope.interact(actor, pos),
    chock: (actor, pos) => chock?.carried(actor) && chock.interact(actor, pos),
    milk: (actor) => free(actor) && milk?.drink(actor),
  };

  const DROPS = {
    hand: (actor, pos, facing) => bridge?.drop(actor, pos, facing) || fire?.plant(actor, pos, facing),
    rope: (actor, pos) => rope?.drop?.(actor, pos),
    chock: (actor, pos) => chock?.drop(actor, pos),
    milk: (actor, pos, facing) => milk?.drop?.(actor, pos, facing),
  };
  const ropeHeld = (actor) => !!rope && rope.state !== 'ground' && rope.holder === actor;

  // What each farmer carries, in the order it was picked up: G puts the last one down. Guests rebuild the same
  // order from what they see, so their HUD names the item the host will drop.
  const order = new Map();
  function carried(actor) {
    const has = {
      hand: !free(actor) || !!fire?.holding?.(actor), rope: ropeHeld(actor),
      chock: !!chock?.carried(actor), milk: !!milk?.carried?.(actor),
    };
    const list = (order.get(actor) ?? []).filter((kind) => has[kind]);
    for (const kind of CARRIED) if (has[kind] && !list.includes(kind)) list.push(kind);
    order.set(actor, list);
    return list;
  }

  // E: a fallen teammate first, then pickups, then the axe and planks, the torch on the wagon or in the ground, pick up the milk,
  // the rope (or tie, wind and untie the one in hand) and the chock (or wedge the one in hand), take the wagon's torch,
  // light a branch. Nothing happens that actions() does not announce.
  function act(actor, pos, facing, key) {
    if (key === DROP_KEY) return !!DROPS[carried(actor).at(-1)]?.(actor, pos, facing);
    if (key) return !!BAG[BAG_KEYS[key]]?.(actor, pos);
    return !!(rescue?.interact(actor, pos) || pickups?.take(actor, pos)
      || bridge?.interact(actor, pos, facing) || (free(actor) && fire?.interact(actor, pos)) || milk?.pickUp(actor, pos)
      || ((ropeOnGround() || free(actor)) && rope?.interact(actor, pos)) || chock?.interact(actor, pos)
      || (free(actor) && fire?.takeBack(actor, pos)) || BAG.matches(actor, pos));
  }
  function use(actor, pos, facing, key = 0) {
    carried(actor);
    const done = act(actor, pos, facing, key);
    carried(actor);
    return done;
  }

  // What can be done right here, for the HUD. Only what a key press would really do: nothing about what is missing.
  // - lines: [{ key, text }], E first (same order and gates as use()), then the bag items that could also be used here;
  // - busy: a rescue under way;
  // - hand: what both hands carry ('torch', 'axe', 'plank') or null;
  // - drop: the carried thing G would put down ('hand', 'rope', 'chock', 'milk') or null;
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
    return { lines, busy, hand, drop: carried(actor).at(-1) ?? null, drink: isFree && !!milk?.idleHint(actor) };
  }

  // A player left: whatever they held lies where they stood.
  function releaseActor(id, pos) {
    for (const item of items) item?.releaseActor?.(id, pos);
  }

  return { use, actions, releaseActor };
}
