// What the team gathers to improve the wagon, and what it can make from it at the workshop. The levels'
// finds hold just enough materials for every upgrade at its maximum: nothing to spare.
// icon: the SVG drawn in the bag and the workshop. hint: what E does by one lying on the ground.
export const MATERIALS = {
  nails: { name: 'Nails', hint: 'pick up a handful of nails', glint: true,
    icon: '<svg viewBox="0 0 24 24"><path d="M7 6h10" stroke="#c9ccd1" stroke-width="3" stroke-linecap="round"/><path d="M12 7v12l-1.2 2.5" stroke="#c9ccd1" stroke-width="2" fill="none" stroke-linecap="round"/></svg>' },
  strips: { name: 'Rubber', hint: 'pick up a rubber strip', glint: true,
    icon: '<svg viewBox="0 0 24 24"><path d="M4 15c4-6 8 2 16-5" stroke="#2b2b2b" stroke-width="4.5" fill="none" stroke-linecap="round"/><path d="M4 15c4-6 8 2 16-5" stroke="#555" stroke-width="1.2" fill="none" stroke-dasharray="2 3"/></svg>' },
  // The headlight's parts: one of each in the whole journey (unique), always hidden well off the way.
  bulb: { name: 'Bulb', hint: 'pick up the bulb', glint: true, unique: true,
    icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="6" fill="#fff6c9" stroke="#c9b35e" stroke-width="1.2"/><rect x="9" y="15" width="6" height="5" rx="1" fill="#9aa0a8"/><path d="M10 9l2 3 2-3" stroke="#d08a1c" stroke-width="1.2" fill="none"/></svg>' },
  flashlight: { name: 'Old flashlight', hint: 'pick up the old flashlight', glint: true, unique: true,
    icon: '<svg viewBox="0 0 24 24"><rect x="3" y="9.5" width="12" height="5" rx="1.5" fill="#7a2f22"/><path d="M15 8h3l3-2v12l-3-2h-3z" fill="#b8bcc2"/><rect x="7" y="8.5" width="3" height="1.5" fill="#333"/></svg>' },
  battery: { name: 'Battery', hint: 'pick up the battery', glint: true, unique: true,
    icon: '<svg viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="12" rx="1.5" fill="#2d3a45"/><rect x="6" y="5.5" width="3" height="2.5" fill="#c9ccd1"/><rect x="15" y="5.5" width="3" height="2.5" fill="#c9ccd1"/><path d="M6.5 13h2M16 13h2M17 12v2" stroke="#ffd75e" stroke-width="1.2"/></svg>' },
};

// cost: materials spent once the craft is done; time: seconds the crafter stays at the wagon;
// max: how many times it can be made (wagon.state.upgrades[id] counts them).
// effect: what it changes, told on the workshop screen. icon: drawn there.
export const UPGRADES = {
  tyre: { name: 'Tires', done: 'fitted', cost: { nails: 2, strips: 1 }, time: 3, max: 4,
    effect: 'One wheel each: it no longer jams on stones and drags half as much there.',
    icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="none" stroke="#2b2b2b" stroke-width="4"/><circle cx="12" cy="12" r="5.6" fill="none" stroke="#c9a46a" stroke-width="1.6"/><path d="M12 6.5v11M6.5 12h11M8.1 8.1l7.8 7.8M15.9 8.1l-7.8 7.8" stroke="#c9a46a" stroke-width="1.1"/><circle cx="12" cy="12" r="1.6" fill="#8a5a2b"/></svg>' },
  // Lights the way ahead, in the dark woods and at night. Fixed for good: it takes the torch holder's place.
  headlight: { name: 'Headlight', done: 'installed', cost: { bulb: 1, flashlight: 1, battery: 1 }, time: 5, max: 1,
    effect: 'Lights the way ahead of the wagon, in the dark woods and at night.',
    icon: '<svg viewBox="0 0 24 24"><path d="M9 5a7 7 0 0 0 0 14z" fill="#b8bcc2" stroke="#6d7178" stroke-width="1.2" stroke-linejoin="round"/><path d="M9 6.5a5.5 5.5 0 0 1 0 11z" fill="#fff1a8"/><path d="M15 8l6-2.5M15.5 12H22M15 16l6 2.5" stroke="#ffd75e" stroke-width="1.8" stroke-linecap="round"/></svg>' },
};
