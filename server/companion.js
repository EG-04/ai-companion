// Wren's "brain" on the server: game state, rules, friendship and talking to the AI.
//
// The important idea: the AI only TALKS. Code makes every decision.
// Wren's moves are picked here first, then the AI is told what she did and only
// writes her line about it, so what she says always matches the board.
// A made-up emotion becomes 'neutral', and friendship can only change by small steps.
//
// Nothing in here draws anything, so a 3D front end (Godot, etc.) can use the same API.

import * as T from '../shared/tictactoe.js';
import { EMOTIONS, ACTIONS, MAX_SAY } from '../shared/wren.js';
import { SYSTEM_PROMPT, REPLY_SCHEMA, BACKUP_LINES } from './personality.js';
import { findName } from './memory.js';

/** Words that mean the player wants to start over. */
const ASKS_FOR_NEW_GAME = /\b(again|new game|another|rematch|restart|start over|reset)\b/i;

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
    /**
     * Optional. While the AI is still writing, this is called with bits of news so the page
     * can show them early: { board } as soon as Wren has moved, then { say } again and again
     * as her line grows word by word. The final answer still comes back as usual.
     * The server sets it for one request at a time (see server/index.js).
     */
    this.onProgress = null;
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
    const where = T.CELL_NAMES[cell];
    this.memory.remember('event', `player put X in the ${where}`);

    const result = T.getResult(this.game.board);
    if (result) return this.#gameOver(result, `The player put an X in the ${where}.`);
    // Don't name the player's square here: the small model mixed it up with her own.
    // It's still in "Recent conversation" if she needs it.
    return this.#wrenTurn();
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
    const empty = !this.game.board.some(Boolean);
    const situation = over ? 'The game is over.'
      : empty ? 'Nobody has moved yet, so there are no moves to talk about.'
      : 'A game is still going on.';
    const reply = await this.#ask(`The player said to you: "${text}"\n${situation}\nAnswer what the player just said. Only talk about the game if they asked about it.`);

    // Backup lines if the AI is unavailable
    if (reply.offline) {
      if (ASKS_FOR_NEW_GAME.test(text)) Object.assign(reply, { say: pick(BACKUP_LINES.newGame), emotion: 'smug', action: 'new_game' });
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
    // A small model sometimes says "new_game" when nobody asked. Throwing away a game the
    // player is in the middle of is annoying, so mid-game the player must have asked for it.
    const midGame = this.game.board.some(Boolean) && !over;
    // After a game, "again?" means a rematch even if the AI forgot to ask for one.
    if (over && ASKS_FOR_NEW_GAME.test(text) && !/\b(no|not|don'?t|stop)\b/i.test(text)) reply.action = 'new_game';
    if (reply.action === 'new_game' && (!midGame || ASKS_FOR_NEW_GAME.test(text))) {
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
      // Wren moves first. Keep the friendship change from what the player just said (if any).
      return this.#wrenTurn('A new game just started and you go first.', line, affection);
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
    const reply = await this.#ask('The player says "You won something!" and a small paper pinwheel appears by your feet. You have never seen one and do not know what it does. React.');
    if (reply.offline) Object.assign(reply, { say: pick(BACKUP_LINES.gift), emotion: 'surprised' });
    return this.#respond(reply, { friendshipBonus: 1, giftGiven: true });
  }

  forget() {
    this.memory.reset();
    this.game = { board: T.newBoard(), first: T.PLAYER };
    return this.hello();
  }

  // ---------- inside ----------

  async #wrenTurn(whatHappened = '', openingLine, affection = 0) {
    // 1. CODE picks Wren's move (always legal) and plays it.
    const { board, first } = this.game;
    const move = T.backupMove(board, this.skill);
    this.game.board = T.applyMove(board, move, T.WREN, first);
    const where = T.CELL_NAMES[move];
    this.memory.remember('event', `Wren put O in the ${where}`);
    this.#progress({ board: this.game.board }); // show her O now, before she starts talking
    const result = T.getResult(this.game.board);
    if (result) this.#countResult(result);

    // 2. THEN the AI is told what she did and only writes her line.
    const outcome = result?.winner === T.WREN ? 'That made three O marks in a row: YOU WON this game!'
      : result?.winner === 'draw' ? 'The board is now full: the game is a draw.'
      : `The game goes on. Now it is the player's turn.`;
    const reply = await this.#ask(`${whatHappened ? whatHappened + '\n' : ''}YOU just put your O in the ${where}. ${outcome}\nSay something about YOUR O in the ${where}. Don't name any other square.`);
    reply.move = move;
    reply.affection = affection; // friendship only changes from what the player SAYS or gives, never from moves

    if (reply.offline) {
      const lines = result?.winner === T.WREN ? BACKUP_LINES.wrenWon : result?.winner === 'draw' ? BACKUP_LINES.draw : BACKUP_LINES.move;
      reply.say = openingLine || pick(lines);
      reply.emotion = result?.winner === T.WREN ? 'smug' : 'thinking';
    }
    return this.#respond(reply);
  }

  async #gameOver(result, whatHappened) {
    this.#countResult(result);
    const text = result.winner === T.PLAYER
      ? `${whatHappened} That made three X marks in a row: the player beat you.`
      : `${whatHappened} The board is full: the game is a draw.`;
    const reply = await this.#ask(`${text} React to the result.`);
    reply.affection = 0; // losing a game never costs the player friendship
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
  async #ask(whatHappened) {
    const m = this.memory.data;
    const { board } = this.game;
    const recent = m.recent.slice(-10).map((r) => r.who === 'event' ? `(${r.text})` : `${r.who === 'wren' ? 'Wren' : 'Player'}: ${r.text}`).join('\n');

    const context = [
      `Player's name: ${m.playerName ?? 'unknown (you could ask)'}`,
      `Score: player ${m.score.player}, Wren ${m.score.wren}, draws ${m.score.draw}. Friendship ${m.friendship}/5.`,
      m.gift === 'given' ? 'Gift: a paper pinwheel the player gave you lies by your feet. You do not know what it does. If the player tells you to blow on it or spin it, set action to "use_gift".' : '',
      m.gift === 'used' ? 'Gift: your paper pinwheel is spinning next to you. You love it.' : '',
      '',
      'Tic-tac-toe board right now (you are O, the player is X, dots are empty):',
      T.describeBoard(board),
      '',
      'Recent conversation:',
      recent || '(nothing yet)',
      '',
      `What just happened: ${whatHappened}`,
      'Answer with the JSON object only.',
    ].filter((line, i, all) => line !== '' || all[i - 1] !== '').join('\n');

    // Pass her line along word by word while the AI writes it (only if someone is listening).
    let shown = '';
    const onText = this.onProgress && ((soFar) => {
      const say = partialSay(soFar);
      if (say && say !== shown) this.#progress({ say: (shown = say) });
    });

    let raw = '';
    try {
      raw = await this.provider.reply({ system: SYSTEM_PROMPT, messages: [{ role: 'user', content: context }], schema: REPLY_SCHEMA, onText });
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

  #progress(news) {
    try {
      this.onProgress?.(news);
    } catch (err) {
      this.log(`[stream] ${err.message}`); // never let showing words early break the real answer
    }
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

/**
 * Read Wren's line out of JSON the AI is still in the middle of writing, e.g.
 * '{"say": "the corner. mi'  ->  'the corner. mi'.  Returns '' if "say" hasn't started yet.
 */
export function partialSay(raw) {
  const start = /"say"\s*:\s*"/.exec(raw ?? '');
  if (!start) return '';
  let out = '';
  for (let i = start.index + start[0].length; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') break; // end of her line
    if (c !== '\\') { out += c; continue; }
    const next = raw[i + 1];
    if (next === undefined) break; // the rest hasn't arrived yet
    if (next === 'u') {
      const hex = raw.slice(i + 2, i + 6);
      if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 5;
    } else {
      out += { n: ' ', t: ' ', r: '' }[next] ?? next;
      i += 1;
    }
  }
  // Same clean-up as tidySay, minus the cutting (the final line is cut properly when it's done).
  const s = out.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').replace(/^["'\s]+/, '').trimEnd();
  return /[{}]/.test(s) ? '' : s.slice(0, MAX_SAY);
}

/** Check every field the AI sent. Anything missing or strange gets a safe default. */
export function cleanReply(r) {
  const out = { say: '', emotion: 'neutral', affection: 0, action: 'none' };
  if (!r || typeof r !== 'object') return out;

  if (typeof r.say === 'string') out.say = tidySay(r.say);
  const emotion = String(r.emotion ?? r.mood ?? '').toLowerCase();
  if (EMOTIONS.includes(emotion)) out.emotion = emotion;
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
