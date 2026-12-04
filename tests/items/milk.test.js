import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createMilk, MILK_BOOST } from '../../src/items/milk.js';

function setup() {
  const homes = [{ x: 0, z: 0, level: 1 }, { x: 10, z: 0, level: 2 }, { x: 20, z: 0, level: 2 }];
  const milk = createMilk(new THREE.Scene(), homes, new Map(), () => new THREE.Group());
  return { milk, at: (x) => ({ x, y: 0, z: 0 }) };
}

test('a carton lies hidden until its own level (re)starts', () => {
  const { milk, at } = setup();
  assert.equal(milk.pickUp('a', at(10)), false);
  milk.restock(1);
  assert.equal(milk.pickUp('a', at(10)), false, 'level 2 still hidden');
  milk.restock(2);
  assert.equal(milk.pickUp('a', at(10)), true);
  assert.equal(milk.pickUp('b', at(0)), true, 'level 1 carton still there');
  milk.restock(2);
  assert.equal(milk.carried('a'), false, 'a restart puts its cartons back');
  assert.equal(milk.carried('b'), true, 'another level\'s carton is left alone');
});

test('one carton at a time per farmer; each one drunk gives its own boost', () => {
  const { milk, at } = setup();
  milk.restock(2);
  assert.equal(milk.pickUp('a', at(10)), true);
  assert.equal(milk.pickUp('a', at(20)), false);
  assert.equal(milk.hint('a', at(20)), '');
  assert.equal(milk.pickUp('b', at(20)), true);
  for (const who of ['a', 'b']) assert.equal(milk.drink(who), true);
  milk.update(2);
  for (const who of ['a', 'b']) assert.equal(milk.power(who), MILK_BOOST, who);
  assert.equal(milk.pickUp('a', at(10)), false, 'drunk cartons are gone');
});

test('a guest takes every carton from the host\'s snapshot and skips what it cannot read', () => {
  const host = setup(), guest = setup();
  host.milk.restock(2);
  host.milk.pickUp('a', host.at(20));
  guest.milk.setRemote(true);
  guest.milk.applySnapshot(host.milk.snapshot());
  assert.equal(guest.milk.carried('a'), true);
  assert.equal(guest.milk.pickUp('b', guest.at(10)), true);
  guest.milk.applySnapshot({ cartons: [{ state: 'flying' }, null], boosts: { a: 'x' } });
  assert.equal(guest.milk.carried('a'), true);
  assert.equal(guest.milk.power('a'), 1);
});
