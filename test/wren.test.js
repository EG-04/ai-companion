import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookOffset, createPokeCounter, MAX_LOOK, POKE_LINES } from '../shared/wren.js';

test('eyes point towards the cursor but never leave the face', () => {
  assert.deepEqual(lookOffset(0, 0), { x: 0, y: 0 });
  const right = lookOffset(500, 0);
  assert.equal(right.x, MAX_LOOK);
  assert.equal(right.y, 0);
  const up = lookOffset(0, -1000);
  assert.ok(up.y < 0 && Math.abs(up.x) < 1e-9);
  for (const [dx, dy] of [[3, 4], [-900, 900], [1e9, -1e9], [60, 0]]) {
    const o = lookOffset(dx, dy);
    assert.ok(Math.hypot(o.x, o.y) <= MAX_LOOK + 1e-9);
  }
  assert.ok(Math.abs(lookOffset(60, 0).x) < MAX_LOOK, 'cursor near her face: smaller move');
  assert.deepEqual(lookOffset(NaN, 5), { x: 0, y: 0 });
});

test('poking Wren a few times quickly makes her sulk, slow pokes do not', () => {
  const pokes = createPokeCounter({ limit: 4, windowMs: 2000 });
  assert.deepEqual([0, 300, 600].map((t) => pokes.poke(t)), [false, false, false]);
  assert.equal(pokes.poke(900), true, '4th quick poke');
  assert.equal(pokes.poke(1000), false, 'count starts over after she sulks');

  const slow = createPokeCounter({ limit: 4, windowMs: 2000 });
  assert.ok([0, 1500, 3000, 4500, 6000].every((t) => slow.poke(t) === false));
  assert.ok(POKE_LINES.annoyed.length && POKE_LINES.fine.length);
});
