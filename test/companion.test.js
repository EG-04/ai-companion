import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { Companion, cleanReply, parseJson, tidySay } from '../server/companion.js';
import { Memory, findName, cleanMemory } from '../server/memory.js';
import * as T from '../shared/tictactoe.js';
const { getResult } = T;

function setup(replies) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wren-'));
  const provider = { name: 'fake', async reply() { const r = replies.shift(); if (r instanceof Error) throw r; return r ?? ''; } };
  const memory = new Memory(path.join(dir, 'memory.json'), 20, () => {});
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
  assert.match(prompts[0], new RegExp(`YOU just put your O in the ${names[res.wren.move]}`));
  assert.doesNotMatch(prompts[0], /What just happened: The player put/, 'only her own move, so she does not mix them up');
  assert.match(prompts[0], /Player's X marks: center\./);
  assert.doesNotMatch(prompts[0], /cell \d/, 'no cell numbers in the prompt');
});

test('the player cannot move out of turn or onto a taken cell', async () => {
  const wren = setup([JSON.stringify({ say: 'ok', emotion: 'happy', move: 4, affection: 0, action: 'none' })]);
  const first = await wren.playerMove(0);
  for (const cell of [0, first.wren.move]) { // the X already there, and wherever Wren put her O
    const res = await wren.playerMove(cell);
    assert.equal(res.rejected, true);
    assert.equal(res.game.board.filter(Boolean).length, 2);
  }
  assert.equal((await wren.playerMove(-1)).rejected, true, 'off the board');
  assert.equal((await wren.playerMove('4')).rejected, true, 'not a number');
  assert.equal((await wren.playerMove(undefined)).rejected, true, 'nothing sent');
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

const say = (text, extra = {}) => JSON.stringify({ say: text, emotion: 'happy', affection: 0, action: 'none', ...extra });

test('names: no false names, and curly apostrophes work', () => {
  assert.equal(findName('call me later'), null);
  assert.equal(findName('names are hard'), null);
  assert.equal(findName('my name’s Sam'), 'Sam');
  assert.equal(findName("name's Jo-"), 'Jo');
});

test('names: "i\'m Ernest" works, "i\'m tired" does not', () => {
  assert.equal(findName("hey wren, i'm Ernest"), 'Ernest');
  assert.equal(findName('I am Sam'), 'Sam');
  assert.equal(findName("I'm Tired"), null);
  assert.equal(findName("i'm ernest"), null, 'lowercase is too easy to mistake for a feeling');
});

test('after a game, "wanna play again?" starts a new game even if the AI forgets to ask', async () => {
  const wren = setup([say('yes! rematch.')]);
  wren.game.board = ['X', 'X', 'X', 'O', 'O', '', '', '', ''];
  const res = await wren.chat('wanna play again?');
  assert.equal(res.game.board.filter(Boolean).length <= 1, true, 'fresh board (Wren may have gone first)');
});

test('a broken memory file is kept as a copy and Wren starts fresh', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wren-'));
  const file = path.join(dir, 'memory.json');
  fs.writeFileSync(file, '{"playerName": "Ern'); // half-written
  const m = new Memory(file, 20, () => {});
  assert.equal(m.data.playerName, null);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('memory.broken-')), 'backup kept');
  assert.equal(m.save(), true);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).friendship, 2);
  assert.ok(!fs.existsSync(file + '.tmp'), 'no temp file left behind');
});

test('odd values in the memory file are fixed, not trusted', () => {
  const m = cleanMemory({ playerName: 5, friendship: '99', score: { player: -3, wren: 'x', draw: 2 }, gift: 'banana', recent: 'oops' });
  assert.deepEqual(m, { playerName: null, friendship: 5, score: { player: 0, wren: 0, draw: 2 }, gift: 'none', recent: [] });
  assert.deepEqual(cleanMemory(null).recent, []);
  assert.deepEqual(cleanMemory([1, 2]).score, { player: 0, wren: 0, draw: 0 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wren-'));
  const file = path.join(dir, 'memory.json');
  fs.writeFileSync(file, '\uFEFF{"playerName":"Ernest","recent":[{"who":"player","text":"hi"},{"who":"hacker"},null]}');
  const loaded = new Memory(file, 20, () => {});
  assert.equal(loaded.data.playerName, 'Ernest', 'Notepad byte-order mark is fine');
  assert.deepEqual(loaded.data.recent, [{ who: 'player', text: 'hi' }]);
});

test('if saving fails, the game keeps going', async () => {
  const wren = setup([say('ok')]);
  wren.memory.file = path.join(wren.memory.file, 'not-a-folder', 'memory.json'); // can't be written
  const fileAsDir = path.dirname(path.dirname(wren.memory.file));
  fs.writeFileSync(fileAsDir, 'x');
  const res = await wren.playerMove(4);
  assert.equal(res.game.board[4], 'X');
});

test('mid-game, a stray "new_game" from the AI does not wipe the board', async () => {
  const wren = setup([say('ok'), say('hi!', { action: 'new_game' }), say('fine. again.', { action: 'new_game' }), say('my move')]);
  await wren.playerMove(4);
  const res = await wren.chat('hello there');
  assert.equal(res.game.board.filter(Boolean).length, 2, 'game kept');
  const again = await wren.chat('can we restart?');
  assert.ok(again.game.board.filter(Boolean).length <= 1, 'player asked, so it starts over');
});

test('Wren takes a win right away instead of dragging it out', () => {
  // O can win now at 2 (top row). Perfect play must take it.
  const board = ['O', 'O', '', 'X', 'X', '', 'X', '', ''];
  for (let i = 0; i < 20; i++) assert.equal(T.backupMove(board, 1), 2);
});

test('full games always end properly: wins, draws, and rematches with either starter', async () => {
  const wren = setup(Array(400).fill(say('hm')));
  for (let game = 0; game < 8; game++) {
    let res = await wren.newGame();
    let guard = 0;
    while (!res.game.result && guard++ < 10) {
      const free = res.game.board.flatMap((v, i) => (v ? [] : [i]));
      assert.equal(res.game.turn, 'X', "it's always the player's turn when the server answers");
      res = await wren.playerMove(free[Math.floor(Math.random() * free.length)]);
      assert.notEqual(res.rejected, true);
    }
    assert.ok(res.game.result, 'game finished');
    assert.deepEqual(res.game.result, getResult(res.game.board));
    assert.equal((await wren.playerMove(res.game.board.indexOf(''))).rejected, true, 'no moves after the game ends');
  }
  const s = wren.memory.data.score;
  assert.equal(s.player + s.wren + s.draw, 8, 'every game counted exactly once');
});
