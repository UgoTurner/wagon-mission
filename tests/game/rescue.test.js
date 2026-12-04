import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHealth } from '../../src/game/health.js';
import { createRescue, RESCUE_WAIT, RESCUE_HOLD, RESCUE_HEALTH } from '../../src/game/rescue.js';

function setup() {
  const health = createHealth();
  ['a', 'b', 'c'].forEach((id) => health.join(id));
  const pos = { a: { x: 0, z: 0 }, b: { x: 1, z: 0 }, c: { x: 30, z: 0 } };
  const rescue = createRescue({ health, positionOf: (id) => pos[id], nameOf: (id) => id.toUpperCase() });
  health.hurt('a', 500);
  rescue.update(0);
  return { health, rescue, pos };
}

test('a teammate staying beside the fallen farmer gets them up where they lay', () => {
  const { health, rescue } = setup();
  assert.equal(rescue.hint('b', { x: 1, z: 0 }), 'E : relever A');
  assert.equal(rescue.interact('c', { x: 30, z: 0 }), false);
  assert.equal(rescue.interact('b', { x: 1, z: 0 }), true);
  rescue.update(RESCUE_HOLD - 0.1);
  assert.equal(health.alive('a'), false);
  assert.match(rescue.hint('b', { x: 1, z: 0 }), /^Tu relèves A… 1 s$/);
  rescue.update(0.2);
  assert.equal(health.get('a'), RESCUE_HEALTH);
  assert.equal(rescue.revivedBy('a'), 'b');
  assert.equal(rescue.state('a'), null);
});

test('walking away cancels the help; on their own the fallen come back after the wait', () => {
  const { health, rescue, pos } = setup();
  rescue.interact('b', pos.b);
  rescue.update(1);
  pos.b = { x: 10, z: 0 };
  rescue.update(0.1);
  assert.deepEqual([rescue.state('a').by, rescue.state('a').held], [null, 0]);
  rescue.update(RESCUE_WAIT);
  assert.equal(health.get('a'), RESCUE_HEALTH);
  assert.equal(rescue.revivedBy('a'), null);
});

test('a guest keeps who helped once the host drops the fallen farmer from its list', () => {
  const { rescue } = setup();
  const guest = createRescue({ health: createHealth(), positionOf: () => null });
  rescue.interact('b', { x: 1, z: 0 });
  guest.applySnapshot(JSON.parse(JSON.stringify(rescue.snapshot())));
  assert.equal(guest.state('a').by, 'b');
  guest.applySnapshot({});
  assert.equal(guest.revivedBy('a'), 'b');
});
