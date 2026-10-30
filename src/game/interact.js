// The E key, the same chain for every player: the host runs it for its own farmer and for each guest's
// forwarded press. tyres and pickups are optional.
export function createInteractions({ bridge, fire, milk, chock, rope, tyres, pickups }) {
  const items = [bridge, fire, milk, chock, rope, tyres, pickups];

  // Pickups first, then the axe and planks, pick up the milk, wedge a carried chock under a wheel, fit a
  // tyre, then the rope gets its turn, then the chock is picked up; with nothing else to do, drink the
  // milk or drop the chock, then the axe or plank. Hands full of axe or plank: no torch, rope or drink.
  function use(actor, pos, facing) {
    const free = !bridge?.busy(actor);
    return !!(pickups?.take(actor, pos)
      || bridge?.interact(actor, pos, facing) || (free && fire?.interact(actor, pos)) || milk?.pickUp(actor, pos)
      || (chock?.carried(actor) && chock.interact(actor, pos)) || tyres?.use(actor, pos)
      || (free && rope?.interact(actor, pos)) || chock?.interact(actor, pos) || (free && fire?.takeBack(actor, pos)) || (free && milk?.drink(actor))
      || chock?.drop(actor, pos) || bridge?.drop(actor, pos, facing) || fire?.plant(actor, pos, facing));
  }

  // Same order and gates as use(): the hint names what E would do. chock.hint covers both the wedge
  // (when carried) and the pick-up, so it is asked at each of the two places use() tries the chock.
  function hint(actor, pos) {
    const free = !bridge?.busy(actor);
    const carried = !!chock?.carried(actor);
    return pickups?.hint(actor, pos)
      || bridge?.hint(actor, pos) || (free && fire?.hint(actor, pos)) || milk?.hint(actor, pos)
      || (carried && chock.hint(actor, pos)) || tyres?.hint(actor, pos)
      || (free && rope?.hint(actor, pos)) || (!carried && chock?.hint(actor, pos)) || (free && fire?.takeBackHint?.(actor, pos)) || (free && milk?.idleHint(actor))
      || fire?.idleHint(actor, pos) || '';
  }

  // A player left: whatever they held lies where they stood.
  function releaseActor(id, pos) {
    for (const item of items) item?.releaseActor?.(id, pos);
  }

  return { use, hint, releaseActor };
}
