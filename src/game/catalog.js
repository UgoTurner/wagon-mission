// What the team gathers to improve the wagon, and what it can make from it at the workshop.
// icon: the SVG drawn in the bag and the workshop. hint: what E does by one lying on the ground.
export const MATERIALS = {
  nails: { name: 'Clous', hint: 'ramasser une poignée de clous', glint: true,
    icon: '<svg viewBox="0 0 24 24"><path d="M7 6h10" stroke="#c9ccd1" stroke-width="3" stroke-linecap="round"/><path d="M12 7v12l-1.2 2.5" stroke="#c9ccd1" stroke-width="2" fill="none" stroke-linecap="round"/></svg>' },
  strips: { name: 'Caoutchouc', hint: 'ramasser une bande de caoutchouc', glint: true,
    icon: '<svg viewBox="0 0 24 24"><path d="M4 15c4-6 8 2 16-5" stroke="#2b2b2b" stroke-width="4.5" fill="none" stroke-linecap="round"/><path d="M4 15c4-6 8 2 16-5" stroke="#555" stroke-width="1.2" fill="none" stroke-dasharray="2 3"/></svg>' },
};

// cost: materials spent once the craft is done; time: seconds the crafter stays at the wagon;
// max: how many times it can be made (wagon.state.upgrades[id] counts them).
export const UPGRADES = {
  tyre: { name: 'Pneus', done: 'posés', cost: { nails: 2, strips: 1 }, time: 3, max: 4 },
};
