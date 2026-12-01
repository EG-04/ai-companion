// Tic-tac-toe rules. This file is the single source of truth for the game.
// It runs in BOTH the browser and the Node server, so the AI can never
// bend the rules: whatever the AI says, its move is checked here first.
//
// Board: an array of 9 cells, each '' (empty), 'X' (player) or 'O' (Wren).
// Cells are numbered like this:
//   0 | 1 | 2
//   3 | 4 | 5
//   6 | 7 | 8

export const PLAYER = 'X';
export const WREN = 'O';

const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
  [0, 3, 6], [1, 4, 7], [2, 5, 8], // columns
  [0, 4, 8], [2, 4, 6],            // diagonals
];

export function newBoard() {
  return Array(9).fill('');
}

/** True if `board` is an array of 9 cells containing only '', 'X' or 'O'. */
export function isValidBoard(board) {
  return Array.isArray(board) && board.length === 9 &&
    board.every((c) => c === '' || c === PLAYER || c === WREN);
}

/** Returns { winner: 'X' | 'O', line: [a,b,c] }, { winner: 'draw' } or null if the game goes on. */
export function getResult(board) {
  for (const [a, b, c] of LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line: [a, b, c] };
    }
  }
  return board.every(Boolean) ? { winner: 'draw' } : null;
}

export function emptyCells(board) {
  const out = [];
  board.forEach((v, i) => { if (!v) out.push(i); });
  return out;
}

/** Whose turn is it? X and O alternate, so count the marks. `firstPlayer` is who started this game. */
export function whoseTurn(board, firstPlayer = PLAYER) {
  const x = board.filter((c) => c === PLAYER).length;
  const o = board.filter((c) => c === WREN).length;
  const second = firstPlayer === PLAYER ? WREN : PLAYER;
  return x === o ? firstPlayer : second; // equal marks: the starter moves again
}

/** The one rule check everybody uses: can `mark` go on `cell` right now? */
export function isLegalMove(board, cell, mark, firstPlayer = PLAYER) {
  return isValidBoard(board) &&
    Number.isInteger(cell) && cell >= 0 && cell <= 8 &&
    board[cell] === '' &&
    !getResult(board) &&
    whoseTurn(board, firstPlayer) === mark;
}

/** Returns a NEW board with the move applied (throws if illegal). */
export function applyMove(board, cell, mark, firstPlayer = PLAYER) {
  if (!isLegalMove(board, cell, mark, firstPlayer)) throw new Error(`Illegal move: ${mark} on ${cell}`);
  const next = [...board];
  next[cell] = mark;
  return next;
}

/** Cells where `mark` would complete three in a row on its next move. */
export function winningCells(board, mark) {
  return emptyCells(board).filter((i) => {
    const next = [...board];
    next[i] = mark;
    return getResult(next)?.winner === mark;
  });
}

// Perfect play (minimax). A quicker win scores higher (and a slower loss scores less badly),
// so Wren takes a win the moment she has one instead of dragging the game out.
function minimax(board, turn, depth = 0) {
  const r = getResult(board);
  if (r) return { score: r.winner === WREN ? 10 - depth : r.winner === PLAYER ? depth - 10 : 0 };
  let best = null;
  for (const i of emptyCells(board)) {
    const next = [...board];
    next[i] = turn;
    const { score } = minimax(next, turn === WREN ? PLAYER : WREN, depth + 1);
    if (!best || (turn === WREN ? score > best.score : score < best.score)) best = { score, cell: i };
  }
  return best;
}

/**
 * Wren's move (the code always picks it, never the AI). `skill` 0..1 is the chance she plays perfectly;
 * otherwise she still takes a win or blocks a loss, but may pick a random cell.
 * (A Wren who never loses is no fun.)
 */
export function backupMove(board, skill = 0.7, random = Math.random) {
  const free = emptyCells(board);
  if (!free.length) return null;
  if (random() < skill) return minimax(board, WREN).cell;
  const win = winningCells(board, WREN);
  if (win.length) return win[0];
  const block = winningCells(board, PLAYER);
  if (block.length) return block[0];
  return free[Math.floor(random() * free.length)];
}

/** Plain-English names for the cells. Small AI models handle these far better than numbers. */
export const CELL_NAMES = [
  'top-left corner', 'top middle', 'top-right corner',
  'middle left', 'center', 'middle right',
  'bottom-left corner', 'bottom middle', 'bottom-right corner',
];

const listCells = (cells) => (cells.length ? cells.map((i) => CELL_NAMES[i]).join(', ') : 'none');

/**
 * Board as text for the AI prompt: a small picture plus who has which cells, in words.
 *   X . O
 *   . X .
 *   . . .
 *   Your O marks: top-right corner. Player's X marks: top-left corner, center. Empty: ...
 */
export function describeBoard(board) {
  const picture = [0, 3, 6].map((r) => board.slice(r, r + 3).map((v) => v || '.').join(' ')).join('\n');
  const cellsOf = (mark) => board.flatMap((v, i) => (v === mark ? [i] : []));
  return `${picture}\nYour O marks: ${listCells(cellsOf(WREN))}.\nPlayer's X marks: ${listCells(cellsOf(PLAYER))}.\nEmpty: ${listCells(emptyCells(board))}.`;
}
