import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../shared/tictactoe.js';

const b = (s) => s.split('').map((c) => (c === '.' ? '' : c));

test('finds a winner and the winning line', () => {
  assert.deepEqual(T.getResult(b('XXX' + 'OO.' + '...')), { winner: 'X', line: [0, 1, 2] });
  assert.deepEqual(T.getResult(b('XOX' + 'XOO' + 'OXX')), { winner: 'draw' });
  assert.equal(T.getResult(b('X........')), null);
});

test('turns alternate, starting with whoever went first', () => {
  assert.equal(T.whoseTurn(T.newBoard(), 'X'), 'X');
  assert.equal(T.whoseTurn(b('X........'), 'X'), 'O');
  assert.equal(T.whoseTurn(T.newBoard(), 'O'), 'O');
  assert.equal(T.whoseTurn(b('O........'), 'O'), 'X');
});

test('illegal moves are refused', () => {
  const board = b('X........');
  assert.equal(T.isLegalMove(board, 0, 'O'), false, 'cell taken');
  assert.equal(T.isLegalMove(board, 1, 'X'), false, 'not your turn');
  assert.equal(T.isLegalMove(board, 9, 'O'), false, 'off the board');
  assert.equal(T.isLegalMove(board, '1', 'O'), false, 'not a number');
  assert.equal(T.isLegalMove(b('XXX' + 'OO.' + '...'), 5, 'O'), false, 'game already over');
  assert.equal(T.isLegalMove(board, 4, 'O'), true);
  assert.throws(() => T.applyMove(board, 0, 'O'));
});

test('backup move wins when it can and blocks when it must', () => {
  const never = () => 0.99; // never plays "perfect", uses the simple rules
  assert.equal(T.backupMove(b('OO.' + 'XX.' + 'X..'), 0, never), 2, 'takes the win');
  assert.equal(T.backupMove(b('XX.' + 'O..' + '...'), 0, never), 2, 'blocks');
  assert.equal(T.backupMove(b('XX.' + 'O..' + '...'), 1), 2, 'perfect play blocks too');
});

test('describes the board in words', () => {
  const text = T.describeBoard(b('X.O' + '.X.' + '...'));
  assert.match(text, /^X \. O\n\. X \.\n\. \. \./);
  assert.match(text, /Your O marks: top-right corner\./);
  assert.match(text, /Player's X marks: top-left corner, center\./);
});
