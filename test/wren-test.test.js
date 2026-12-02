// Checks the "npm run wren-test" tool itself, using a fake AI (no Ollama needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScenarios, summarize } from '../tools/wren-test/runner.js';
import { SCENARIOS } from '../tools/wren-test/scenarios.js';
import { checkReply } from '../tools/wren-test/checks.js';

const fakeProvider = (make) => ({ name: 'fake', async reply() { return JSON.stringify(make()); } });

test('every scenario runs and the scripted games end the way they should', async () => {
  let n = 0;
  const entries = await runScenarios({
    provider: fakeProvider(() => ({ say: `hmm. line number ${++n}... fine.`, emotion: 'pout', affection: 0, action: 'none' })),
    scenarios: SCENARIOS,
  });
  assert.ok(entries.length >= 30, `expected at least 30 replies, got ${entries.length}`);
  const winner = (name) => entries.find((e) => e.scenario === name && e.kind === 'move').result?.winner;
  assert.equal(winner('Player wins, then rematch'), 'X');
  assert.equal(winner('Wren wins'), 'O');
  assert.equal(winner('Draw, then a gift'), 'draw');
  assert.ok(entries.some((e) => e.kind === 'gift' && !e.offline), 'the gift step should reach the AI');
  assert.ok(summarize(entries).passRate > 0);
});

test('bad replies get caught', () => {
  const base = { step: {}, kind: 'chat', offline: false, earlierSays: [], playerCells: [], result: null };
  const failed = (say, rawObj = {}, extra = {}) => checkReply({ ...base, ...extra, say, rawObj: { say, emotion: 'happy', affection: 0, action: 'none', ...rawObj } })
    .filter((c) => !c.ok).map((c) => c.name);

  assert.deepEqual(failed('ha. my turn.'), []);
  assert.ok(failed('As an AI language model, I cannot play.').includes('in character'));
  assert.ok(failed('i took cell 4.').includes('no cell numbers'));
  assert.ok(failed('hi', { emotion: 'angry' }).includes('valid emotion'));
  assert.ok(failed('word '.repeat(30).trim()).includes('short'));
  assert.ok(failed('ok', { action: 'new_game' }).includes('right action'));
  // She moved to the bottom-right corner but says she took the center.
  assert.ok(failed('the center. mine.', {}, { kind: 'move', move: 8 }).includes('matches her move'));
  assert.deepEqual(failed('the bottom right. mine.', {}, { kind: 'move', move: 8 }), []);
  assert.ok(failed('i win!', {}, { kind: 'move', move: 8 }).includes('no made-up result'));
  assert.ok(failed('', {}, { offline: true }).includes('ai answered'));
});
