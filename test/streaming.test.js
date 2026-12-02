// Streaming: Wren's line shows up word by word while the AI is still writing it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { Companion, partialSay } from '../server/companion.js';
import { Memory } from '../server/memory.js';
import { createOllamaProvider } from '../server/providers/ollama.js';

test('partialSay reads her line out of half-written JSON', () => {
  assert.equal(partialSay(''), '');
  assert.equal(partialSay('{"sa'), '');
  assert.equal(partialSay('{"say": "the cor'), 'the cor');
  assert.equal(partialSay('{"say": "the corner. '), 'the corner.');
  assert.equal(partialSay('{"say":"done.", "emotion":"smug"}'), 'done.');
  assert.equal(partialSay('{"say":"wait \\"what\\"'), 'wait "what"');
  assert.equal(partialSay('{"say":"half an escape \\'), 'half an escape');
  assert.equal(partialSay('{"say":"caf\\u00e9 \\u00'), 'café');
  assert.equal(partialSay('{"say":"{oops'), '');
});

/** A pretend Ollama that sends a reply a few letters at a time, like the real one. */
function fakeOllama(pieces) {
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const { stream } = JSON.parse(body);
    if (!stream) return res.end(JSON.stringify({ message: { content: pieces.join('') }, done: true }));
    res.setHeader('Content-Type', 'application/x-ndjson');
    for (const p of pieces) {
      // split one line across two network chunks to check the reader puts it back together
      const line = JSON.stringify({ message: { content: p }, done: false }) + '\n';
      res.write(line.slice(0, 5));
      await new Promise((r) => setTimeout(r, 2));
      res.write(line.slice(5));
    }
    res.end(JSON.stringify({ message: { content: '' }, done: true }));
  });
  return new Promise((resolve) => server.listen(0, () => resolve(server)));
}

test('the Ollama provider streams text when asked, and still works without streaming', async () => {
  const pieces = ['{"say": "', 'the ', 'corner', '. mine.", ', '"emotion": "smug", "affection": 0, "action": "none"}'];
  const server = await fakeOllama(pieces);
  try {
    const ollama = createOllamaProvider({ url: `http://localhost:${server.address().port}` });
    const seen = [];
    const raw = await ollama.reply({ system: 's', messages: [], onText: (t) => seen.push(t) });
    assert.equal(raw, pieces.join(''));
    assert.equal(seen.length, pieces.length);
    assert.deepEqual(seen.map(partialSay), ['', 'the', 'the corner', 'the corner. mine.', 'the corner. mine.']);
    assert.equal(await ollama.reply({ system: 's', messages: [] }), pieces.join(''));
  } finally {
    server.close();
  }
});

test('Wren shows her move first, then her line grows, then the full answer arrives', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wren-'));
  const full = '{"say": "hmm... the middle. obviously.", "emotion": "smug", "affection": 0, "action": "none"}';
  const provider = {
    name: 'fake',
    async reply({ onText }) {
      for (let i = 1; i <= full.length; i += 7) onText?.(full.slice(0, i));
      return full;
    },
  };
  const wren = new Companion({ provider, memory: new Memory(path.join(dir, 'm.json'), 20, () => {}), log: () => {} });
  const news = [];
  wren.onProgress = (n) => news.push(n);
  const answer = await wren.playerMove(0);

  assert.ok(news[0].board, 'the board (with her O) comes first');
  assert.equal(news[0].board.filter(Boolean).length, 2);
  const says = news.slice(1).map((n) => n.say);
  assert.ok(says.length > 2, 'her line arrives in several pieces');
  says.forEach((s, i) => i && assert.ok(s.startsWith(says[i - 1]), 'each piece continues the last'));
  assert.equal(says.at(-1), 'hmm... the middle. obviously.');
  assert.equal(answer.wren.say, 'hmm... the middle. obviously.');
});

test('a broken listener never breaks the real answer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wren-'));
  const provider = { name: 'fake', async reply({ onText }) { onText?.('{"say": "hi'); return '{"say": "hi there", "emotion": "happy"}'; } };
  const wren = new Companion({ provider, memory: new Memory(path.join(dir, 'm.json'), 20, () => {}), log: () => {} });
  wren.onProgress = () => { throw new Error('page went away'); };
  const answer = await wren.chat('hello');
  assert.equal(answer.wren.say, 'hi there');
  assert.equal(answer.wren.offline, false);
});
