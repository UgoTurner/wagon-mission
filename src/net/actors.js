// Every farmer in the world (local or remote), keyed by player id, so shared items can find
// who is acting on them.
export function createActors() {
  const map = new Map();
  let self = 'me';
  return {
    set: (id, actor) => map.set(id, actor),
    remove: (id) => map.delete(id),
    get: (id) => map.get(id),
    ids: () => [...map.keys()],
    setSelf: (id) => { self = id; },
    get self() { return self; },
  };
}
