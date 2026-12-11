// Level 1: from the mill up the slope to the plateau. The climb is too steep to push: the rope over the
// big oak works as a pulley.
export default {
  // On the plateau beyond the big oak up the slope to the right of the mill.
  flag: ({ climbOak, millPos }) => {
    const dx = climbOak.x - millPos.x, dz = climbOak.z - millPos.z, d = Math.hypot(dx, dz);
    return { center: { x: climbOak.x + (dx / d) * 9, z: climbOak.z + (dz / d) * 9 }, from: climbOak, fade: 12 };
  },
  start: ({ cartStart }) => cartStart,
  par: { gold: 90, silver: 150, bronze: 240 },
  finds: [{ seed: 101, nails: 2, strips: 1, honey: 2, box: 1, bulb: 1 }],
  branchesAlong: true,
  // A golden morning at the mill.
  mood: { light: [1.1, 1.0, 0.84], fog: [1.06, 1.0, 0.92] },
};
