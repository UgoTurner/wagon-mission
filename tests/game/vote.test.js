import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVote } from '../../src/game/vote.js';

test('the restart passes only once every player said yes', () => {
  const vote = createVote();
  const players = ['a', 'b', 'c'];
  assert.equal(vote.press('a', players), false);
  assert.equal(vote.press('a', players), false);
  assert.equal(vote.press('b', players), false);
  assert.deepEqual(vote.yes, ['a', 'b']);
  assert.equal(vote.press('c', players), true);
  assert.equal(vote.open, false);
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

test('the last player holding out leaving passes the vote; the only yes leaving drops it', () => {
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
