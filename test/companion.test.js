import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { Companion, cleanReply, parseJson, tidySay } from '../server/companion.js';
import { Memory, findName } from '../server/memory.js';

function setup(replies) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wren-'));
  const provider = { name: 'fake', async reply() { const r = replies.shift(); if (r instanceof Error) throw r; return r ?? ''; } };
  const memory = new Memory(path.join(dir, 'memory.json'));
  return new Companion({ provider, memory, log: () => {} });
}

test('reads JSON even when the model wraps it in text', () => {
  assert.deepEqual(parseJson('sure! ```json\n{"say":"hi"}\n```'), { say: 'hi' });
  assert.equal(parseJson('no json here'), null);
});

test('cleanReply throws away anything strange', () => {
  const r = cleanReply({ say: 'hi 😀', emotion: 'furious', move: '4', affection: 7, action: 'delete_everything' });
  assert.deepEqual(r, { say: 'hi', emotion: 'neutral', affection: 0, action: 'none' });
  assert.equal(tidySay('{"say": "oops"}'), '');
  assert.ok(tidySay('word '.repeat(80)).length <= 163);
});

test('finds names', () => {
  assert.equal(findName('hi, my name is ernest'), 'Ernest');
  assert.equal(findName('call me Sam!'), 'Sam');
  assert.equal(findName("i'm tired"), null);
});

test('code picks Wren\'s move first, and the AI is told exactly where she went', async () => {
  const prompts = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wren-'));
  const provider = { name: 'fake', async reply({ messages }) { prompts.push(messages[0].content); return JSON.stringify({ say: 'mine!', emotion: 'smug', move: 4, affection: 0, action: 'none' }); } };
  const wren = new Companion({ provider, memory: new Memory(path.join(dir, 'm.json')), log: () => {} });
  const res = await wren.playerMove(4); // player takes the center; the AI "asks" for the center too
  assert.equal(res.game.board[4], 'X');
  assert.notEqual(res.wren.move, 4, 'the AI cannot choose the move');
  assert.equal(res.game.board[res.wren.move], 'O');
  assert.equal(res.game.board.filter((c) => c === 'O').length, 1);
  assert.equal(res.wren.say, 'mine!');
  const names = ['top-left corner', 'top middle', 'top-right corner', 'middle left', 'center', 'middle right', 'bottom-left corner', 'bottom middle', 'bottom-right corner'];
  assert.match(prompts[0], new RegExp(`YOU put your O in the ${names[res.wren.move]}`));
  assert.match(prompts[0], /Player's X marks: center\./);
  assert.doesNotMatch(prompts[0], /cell \d/, 'no cell numbers in the prompt');
});

test('the player cannot move out of turn or onto a taken cell', async () => {
  const wren = setup([JSON.stringify({ say: 'ok', emotion: 'happy', move: 4, affection: 0, action: 'none' })]);
  await wren.playerMove(0);
  const res = await wren.playerMove(4);
  assert.equal(res.rejected, true);
  assert.equal(res.game.board.filter(Boolean).length, 2);
});

test('when the AI is down, Wren uses backup lines and still plays', async () => {
  const wren = setup([new Error('connection refused')]);
  const res = await wren.playerMove(4);
  assert.equal(res.wren.offline, true);
  assert.ok(res.wren.say.length > 0);
  assert.equal(res.game.board.filter((c) => c === 'O').length, 1);
});

test('friendship moves at most one step from the AI and stays in range', async () => {
  const wren = setup(Array(10).fill(JSON.stringify({ say: 'yay', emotion: 'happy', move: null, affection: 1, action: 'none' })));
  for (let i = 0; i < 8; i++) await wren.chat('you are great');
  assert.equal(wren.memory.data.friendship, 5);
});

test('gift can only be given after a game, and used only after it was given', async () => {
  const wren = setup([JSON.stringify({ say: 'ooh', emotion: 'happy', move: null, affection: 0, action: 'use_gift' })]);
  await wren.chat('blow on it');
  assert.equal(wren.memory.data.gift, 'none', 'no gift yet, so use_gift is ignored');
  const res = await wren.giveGift();
  assert.equal(res.rejected, true, 'no finished game yet');
});

test('remembers the player name', async () => {
  const wren = setup([JSON.stringify({ say: 'nice name', emotion: 'happy', move: null, affection: 0, action: 'none' })]);
  const res = await wren.chat('my name is Ernest');
  assert.equal(res.memory.playerName, 'Ernest');
  assert.match(wren.hello().wren.say, /Ernest/);
});

test('moves and game results never change friendship, only what the player says', async () => {
  const grumpy = JSON.stringify({ say: 'hmph', emotion: 'pout', affection: -1, action: 'none' });
  const wren = setup(Array(12).fill(grumpy));
  const start = wren.memory.data.friendship;
  for (const cell of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
    if (wren.game.board[cell] === '' && !(await import('../shared/tictactoe.js')).getResult(wren.game.board)) await wren.playerMove(cell);
  }
  assert.equal(wren.memory.data.friendship, start);
  await wren.chat('you are annoying');
  assert.equal(wren.memory.data.friendship, start - 1);
});
