// Wren's "brain" on the server: game state, rules, friendship and talking to the AI.
//
// The important idea: the AI only SUGGESTS things (what to say, a face, a move).
// This code decides what actually happens. A bad move from the AI is replaced,
// a made-up emotion becomes 'neutral', and friendship can only change by small steps.
//
// Nothing in here draws anything, so a 3D front end (Godot, etc.) can use the same API.

import * as T from '../shared/tictactoe.js';
import { EMOTIONS, ACTIONS, MAX_SAY } from '../shared/wren.js';
import { SYSTEM_PROMPT, REPLY_SCHEMA, BACKUP_LINES } from './personality.js';
import { findName } from './memory.js';

const pick = (list, random = Math.random) => list[Math.floor(random() * list.length)];

export class Companion {
  /**
   * @param {{ provider: object, memory: import('./memory.js').Memory, skill?: number, log?: Function }} opts
   */
  constructor({ provider, memory, skill = 0.7, log = console.log }) {
    this.provider = provider;
    this.memory = memory;
    this.skill = skill;
    this.log = log;
    this.game = { board: T.newBoard(), first: T.PLAYER };
    this.busy = false;
  }

  // ---------- things the browser can ask for (see server/index.js) ----------

  /** Page just opened: say hello. Uses a backup line so it's instant. */
  hello() {
    const name = this.memory.data.playerName;
    const say = name ? pick(BACKUP_LINES.greetName).replace('{name}', name) : pick(BACKUP_LINES.greet);
    return this.#respond({ say, emotion: 'smug', move: null, offline: false });
  }

  /** The player clicked a cell. */
  async playerMove(cell) {
    const { board, first } = this.game;
    if (!T.isLegalMove(board, cell, T.PLAYER, first)) {
      return this.#respond({ say: "hey. you can't go there.", emotion: 'pout', move: null }, { rejected: true });
    }
    this.game.board = T.applyMove(board, cell, T.PLAYER, first);
    this.memory.remember('event', `player put X on cell ${cell}`);

    const result = T.getResult(this.game.board);
    if (result) return this.#gameOver(result, `The player put X on cell ${cell}.`);
    return this.#wrenTurn(`The player put X on cell ${cell}. Now it is your turn to move.`);
  }

  /** The player typed something. */
  async chat(text) {
    text = String(text ?? '').trim().slice(0, 200);
    if (!text) return this.#respond({ say: '...?', emotion: 'thinking', move: null });
    this.memory.remember('player', text);

    // Names are picked up by code, not the AI, so it's reliable.
    const name = findName(text);
    if (name) this.memory.data.playerName = name;

    const over = Boolean(T.getResult(this.game.board));
    const situation = over ? 'The game is over.' : `It is the player's turn in the game.`;
    const reply = await this.#ask(`The player said to you: "${text}"\n${situation} Do not move: set "move" to null.`, false);

    // Backup lines if the AI is unavailable
    if (reply.offline) {
      if (/\b(again|new game|another|rematch|restart)\b/i.test(text)) Object.assign(reply, { say: pick(BACKUP_LINES.newGame), emotion: 'smug', action: 'new_game' });
      else if (/\b(no|nope|not allowed|stop|cheat)\b/i.test(text)) Object.assign(reply, { say: pick(BACKUP_LINES.no), emotion: 'pout' });
      else if (this.memory.data.gift === 'given' && /\b(blow|spin|wind|wave)\b/i.test(text)) Object.assign(reply, { say: pick(BACKUP_LINES.useGift), emotion: 'happy', action: 'use_gift' });
      else if (name) Object.assign(reply, { say: pick(BACKUP_LINES.name).replace('{name}', name), emotion: 'happy' });
      else reply.say = pick(BACKUP_LINES.chat);
    }

    // The AI can only *ask* for actions; code checks they make sense right now.
    let extra = {};
    if (reply.action === 'use_gift' && this.memory.data.gift === 'given') {
      this.memory.data.gift = 'used';
      extra.friendshipBonus = 1;
      extra.giftUsed = true;
    }
    if (reply.action === 'new_game') {
      return this.newGame(reply.say, reply.emotion, reply.affection);
    }
    return this.#respond(reply, extra);
  }

  /** "New game" button (or Wren agreed to a rematch). Starting player alternates each game. */
  async newGame(line, emotion, affection = 0) {
    const hadMoves = this.game.board.some(Boolean);
    const first = hadMoves ? (this.game.first === T.PLAYER ? T.WREN : T.PLAYER) : this.game.first;
    this.game = { board: T.newBoard(), first };
    this.memory.remember('event', `new game, ${first === T.WREN ? 'Wren' : 'player'} goes first`);

    if (first === T.WREN) {
      return this.#wrenTurn('A new game just started and you go first. Pick your move.', line);
    }
    return this.#respond({ say: line || 'new game. you go first. go on.', emotion: emotion || 'smug', move: null, affection });
  }

  /** The player gives Wren the prize (only after a game has finished, only once). */
  async giveGift() {
    if (this.memory.data.gift !== 'none' || !T.getResult(this.game.board)) {
      return this.#respond({ say: 'huh?', emotion: 'thinking', move: null }, { rejected: true });
    }
    this.memory.data.gift = 'given';
    this.memory.remember('event', 'the player gave Wren a prize: a paper pinwheel');
    const reply = await this.#ask('The player says "You won something!" and a small paper pinwheel appears by your feet. You have never seen one and do not know what it does. React. Do not move: set "move" to null.', false);
    if (reply.offline) Object.assign(reply, { say: pick(BACKUP_LINES.gift), emotion: 'surprised' });
    return this.#respond(reply, { friendshipBonus: 1, giftGiven: true });
  }

  forget() {
    this.memory.reset();
    this.game = { board: T.newBoard(), first: T.PLAYER };
    return this.hello();
  }

  // ---------- inside ----------

  async #wrenTurn(whatHappened, openingLine) {
    const reply = await this.#ask(whatHappened, true);
    const { board, first } = this.game;

    // RULE CHECK: use the AI's move only if it's legal. Otherwise code picks one.
    let move = reply.move;
    if (!T.isLegalMove(board, move, T.WREN, first)) {
      if (!reply.offline) this.log(`[rules] AI suggested move ${JSON.stringify(move)}, which isn't legal. Using a backup move.`);
      move = T.backupMove(board, this.skill);
      reply.moveFromAI = false;
    }
    this.game.board = T.applyMove(board, move, T.WREN, first);
    reply.move = move;
    this.memory.remember('event', `Wren put O on cell ${move}`);

    const result = T.getResult(this.game.board);
    if (reply.offline) {
      const lines = result?.winner === T.WREN ? BACKUP_LINES.wrenWon : result?.winner === 'draw' ? BACKUP_LINES.draw : BACKUP_LINES.move;
      reply.say = openingLine || pick(lines);
      reply.emotion = result?.winner === T.WREN ? 'smug' : 'thinking';
    }
    if (result) this.#countResult(result);
    return this.#respond(reply);
  }

  async #gameOver(result, whatHappened) {
    this.#countResult(result);
    const text = result.winner === T.PLAYER
      ? `${whatHappened} That made three in a row: the player beat you.`
      : `${whatHappened} The board is full: the game is a draw.`;
    const reply = await this.#ask(`${text} React to the result. Do not move: set "move" to null.`, false);
    if (reply.offline) {
      reply.say = pick(result.winner === T.PLAYER ? BACKUP_LINES.playerWon : BACKUP_LINES.draw);
      reply.emotion = result.winner === T.PLAYER ? 'pout' : 'neutral';
    }
    return this.#respond(reply);
  }

  #countResult(result) {
    const s = this.memory.data.score;
    if (result.winner === T.PLAYER) s.player++;
    else if (result.winner === T.WREN) s.wren++;
    else s.draw++;
  }

  /** Build the prompt, call the AI, and turn its answer into something safe to use. */
  async #ask(whatHappened, needMove) {
    const m = this.memory.data;
    const { board } = this.game;
    const free = T.emptyCells(board);
    const recent = m.recent.slice(-10).map((r) => r.who === 'event' ? `(${r.text})` : `${r.who === 'wren' ? 'Wren' : 'Player'}: ${r.text}`).join('\n');

    const context = [
      `Player's name: ${m.playerName ?? 'unknown (you could ask)'}`,
      `Score: player ${m.score.player}, Wren ${m.score.wren}, draws ${m.score.draw}. Friendship ${m.friendship}/5.`,
      m.gift === 'given' ? 'Gift: a paper pinwheel the player gave you lies by your feet. You do not know what it does. If the player tells you to blow on it or spin it, set action to "use_gift".' : '',
      m.gift === 'used' ? 'Gift: your paper pinwheel is spinning next to you. You love it.' : '',
      '',
      'Tic-tac-toe board (you are O, the player is X, numbers are empty cells):',
      T.boardToText(board),
      needMove ? `Empty cells you may choose: ${JSON.stringify(free)}.` : '',
      needMove && T.winningCells(board, T.WREN).length ? `You can win right now with cell ${T.winningCells(board, T.WREN)[0]}.` : '',
      needMove && T.winningCells(board, T.PLAYER).length ? `Careful: the player wins next turn unless you take cell ${T.winningCells(board, T.PLAYER)[0]}.` : '',
      '',
      'Recent conversation:',
      recent || '(nothing yet)',
      '',
      `What just happened: ${whatHappened}`,
      'Answer with the JSON object only.',
    ].filter((line, i, all) => line !== '' || all[i - 1] !== '').join('\n');

    let raw = '';
    try {
      raw = await this.provider.reply({ system: SYSTEM_PROMPT, messages: [{ role: 'user', content: context }], schema: REPLY_SCHEMA });
    } catch (err) {
      this.log(`[ai] ${this.provider.name} failed: ${err.message}`);
      return { ...cleanReply(null), offline: true };
    }
    const reply = cleanReply(parseJson(raw));
    if (!reply.say) {
      if (raw) this.log(`[ai] couldn't use this reply, using a backup line instead: ${raw.slice(0, 200)}`);
      return { ...reply, offline: true };
    }
    return reply;
  }

  #respond(reply, extra = {}) {
    const m = this.memory;
    // Friendship: at most one heart up or down from the AI per reply, plus bonuses decided by code.
    const change = m.changeFriendship((reply.affection ?? 0) + (extra.friendshipBonus ?? 0));
    if (reply.say && !extra.rejected) m.remember('wren', reply.say);
    m.save();

    const result = T.getResult(this.game.board);
    return {
      wren: { say: reply.say, emotion: reply.emotion, move: reply.move ?? null, offline: Boolean(reply.offline) },
      game: {
        board: this.game.board,
        first: this.game.first,
        result,
        turn: result ? null : T.whoseTurn(this.game.board, this.game.first),
      },
      memory: m.publicView(),
      friendshipChange: change,
      rejected: Boolean(extra.rejected),
      giftGiven: Boolean(extra.giftGiven),
      giftUsed: Boolean(extra.giftUsed),
    };
  }
}

/** Pull a JSON object out of the model's text, even if it wrapped it in ```json fences or chatter. */
export function parseJson(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Check every field the AI sent. Anything missing or strange gets a safe default. */
export function cleanReply(r) {
  const out = { say: '', emotion: 'neutral', move: null, affection: 0, action: 'none' };
  if (!r || typeof r !== 'object') return out;

  if (typeof r.say === 'string') out.say = tidySay(r.say);
  const emotion = String(r.emotion ?? r.mood ?? '').toLowerCase();
  if (EMOTIONS.includes(emotion)) out.emotion = emotion;
  const move = typeof r.move === 'string' && /^\d$/.test(r.move.trim()) ? Number(r.move) : r.move;
  if (Number.isInteger(move)) out.move = move;
  const aff = Number(r.affection);
  if (aff === -1 || aff === 0 || aff === 1) out.affection = aff;
  if (ACTIONS.includes(r.action)) out.action = r.action;
  return out;
}

/** Keep lines short and readable: no JSON bits, no emoji, cut long lines at a sentence end. */
export function tidySay(text) {
  let s = text
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/^["'\s]+|["'\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (/[{}]/.test(s)) return ''; // model leaked JSON into the speech: treat as unusable
  if (s.length > MAX_SAY) {
    const cut = s.slice(0, MAX_SAY);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    s = end > 40 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '') + '...';
  }
  return s;
}
