import { facing, seg } from './route.js';

const jettyEnd = (crossing) => crossing.toWorld(crossing.JETTY_END, 0);
const bankEnd = (crossing) => crossing.toWorld(-crossing.JETTY_END, 0);

// Level 3: down to the river, over the bridge the farmers build, to the north bank at the foot of the mountains.
export default {
  // 13 m from the jetty end: a short fade keeps the pad off it.
  flag: ({ crossing }) => ({ center: crossing.toWorld(-crossing.JETTY_END - 13, 0), from: bankEnd(crossing), fade: 8 }),
  start: ({ prev, crossing }) => facing(prev, jettyEnd(crossing)),
  route: ({ start, flag, crossing }) => [seg(start, jettyEnd(crossing)), seg(jettyEnd(crossing), bankEnd(crossing)), seg(bankEnd(crossing), flag)],
  par: { gold: 180, silver: 270, bronze: 390 },
  finds: [{ seed: 303, nails: 2, strips: 1, honey: 2, box: 2, branch: 4 }],
  // On the way down to the jetty: for the planks and the climb up the north bank.
  milk: ({ start, crossing }) => {
    const j = jettyEnd(crossing);
    return [{ x: 0.5 * start.x + 0.5 * j.x, z: 0.5 * start.z + 0.5 * j.z }];
  },
  status: ({ bridge }) => `planches du pont ${bridge.planksLaid}/2`,
  // Work done on the bridge earlier is kept: only restarting this level puts the puzzle back.
  enter: ({ bridge }, { restart }) => { if (restart) bridge.reset(); },
};
