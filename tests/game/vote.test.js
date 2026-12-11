import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVote, votesNeeded } from '../../src/game/vote.js';

test('the restart passes once more than half the players said yes', () => {
  // [players, yes needed]
  for (const [count, needed] of [[1, 1], [2, 2], [3, 2], [4, 3], [10, 6]]) {
    const players = Array.from({ length: count }, (_, i) => `p${i}`);
    const vote = createVote();
    assert.equal(votesNeeded(count), needed);
    assert.equal(vote.press('p0', players), needed === 1, `${count} players, pressing twice counts once`);
    for (let i = 0; i < needed - 1; i++) assert.equal(vote.press(players[i], players), false, `${count} players, yes ${i + 1}`);
    if (needed > 1) {
      assert.deepEqual(vote.yes, players.slice(0, needed - 1));
      assert.equal(vote.press(players[needed - 1], players), true, `${count} players`);
    }
    assert.equal(vote.open, false);
  }
});

test('a vote lapses after its time and someone outside the game cannot vote', () => {
  const vote = createVote({ time: 15 });
  assert.equal(vote.press('x', ['a', 'b']), false);
  assert.equal(vote.open, false);
  vote.press('a', ['a', 'b']);
  vote.update(14, ['a', 'b']);
  assert.equal(vote.open, true);
  vote.update(1.1, ['a', 'b']);
  assert.equal(vote.open, false);
});

test('a player leaving can tip the vote into a majority; the only yes leaving drops it', () => {
  const vote = createVote();
  vote.press('a', ['a', 'b']);
  assert.equal(vote.update(0.1, ['a']), true);
  vote.press('a', ['a', 'b']);
  assert.equal(vote.update(0.1, ['b']), false);
  assert.equal(vote.open, false);
});

test('a guest applies the host vote and ignores a malformed one', () => {
  const vote = createVote();
  vote.applySnapshot({ yes: ['a'], left: 9 });
  assert.deepEqual([vote.yes, vote.left], [['a'], 9]);
  vote.applySnapshot({ yes: 'a', left: 9 });
  assert.equal(vote.open, false);
});
