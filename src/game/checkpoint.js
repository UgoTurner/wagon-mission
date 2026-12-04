// What each level started with. Restarting a level puts it all back (the bag, what lies about, the tyres):
// what was gathered or burnt since comes back, and none of it can be gathered twice by restarting.
// parts: { name: { snapshot(), applySnapshot(s) } }.
export function createCheckpoint(parts) {
  let level = null, saved = null;
  const entries = Object.entries(parts);

  function enter(index) {
    if (index === level && saved) {
      for (const [name, part] of entries) part.applySnapshot(structuredClone(saved[name]));
      return;
    }
    level = index;
    saved = Object.fromEntries(entries.map(([name, part]) => [name, structuredClone(part.snapshot())]));
  }

  return { enter };
}
