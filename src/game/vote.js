export const VOTE_TIME = 15;

// More than half: a tie does not pass, so two players both have to agree.
export const votesNeeded = (players) => Math.floor(players / 2) + 1;

// A level restart most of the team agrees to. The first R opens the vote, each R adds a yes; it passes
// once more than half the players said yes and lapses after VOTE_TIME. The host owns it; guests apply
// its snapshot. Unanimity was dropped: in a big team one distracted player blocked every restart.
export function createVote({ time = VOTE_TIME } = {}) {
  let yes = [], left = 0;
  const clear = () => { yes = []; left = 0; };
  const passed = (players) => yes.filter((id) => players.includes(id)).length >= votesNeeded(players.length);

  // true when this yes completes the vote (which is then over).
  function press(id, players) {
    if (!players.includes(id)) return false;
    if (!yes.length) left = time;
    if (!yes.includes(id)) yes = [...yes, id];
    if (!passed(players)) return false;
    clear();
    return true;
  }

  // A player who left no longer counts, and may have been the one the vote was waiting for.
  function update(dt, players) {
    if (!yes.length) return false;
    yes = yes.filter((id) => players.includes(id));
    if (passed(players)) { clear(); return true; }
    left -= dt;
    if (left <= 0 || !yes.length) clear();
    return false;
  }

  return {
    press, update, clear,
    get open() { return yes.length > 0; },
    get yes() { return yes; },
    get left() { return left; },
    snapshot: () => ({ yes, left }),
    applySnapshot(s) {
      const ok = Array.isArray(s.yes) && s.yes.every((id) => typeof id === 'string') && Number.isFinite(s.left);
      yes = ok ? s.yes : [];
      left = ok ? s.left : 0;
    },
  };
}
