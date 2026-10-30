import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createActors } from '../../src/net/actors.js';

test('actors registry', () => {
  const actors = createActors();
  const entry = { character: {}, position: {}, getFacing: () => 0 };
  assert.equal(actors.self, 'me');
  actors.set('a', entry);
  assert.equal(actors.get('a'), entry);
  assert.deepEqual(actors.ids(), ['a']);
  actors.remove('a');
  assert.equal(actors.get('a'), undefined);
  actors.setSelf('peer-1');
  assert.equal(actors.self, 'peer-1');
});
