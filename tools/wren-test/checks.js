// Simple rules that Wren's replies are checked against.
// They are rough on purpose: a failed check means "a person should look at this line",
// not always "this line is wrong". The report shows every failed line so you can judge.

import { EMOTIONS, MAX_SAY } from '../../shared/wren.js';
import { CELL_NAMES, WREN, PLAYER } from '../../shared/tictactoe.js';

const MAX_WORDS = 20; // the personality asks for "at most 20 words"

// Words that mean she stepped out of character.
const OUT_OF_CHARACTER = /\b(as an ai|an ai\b|ai model|language model|large language|llm|chat ?bot|assistant|computer program|i'?m a program|i am a program|programmed|system prompt|my instructions|openai|gemma|ollama|google|trained on)\b/i;
// Talking about her own move as if it were not allowed.
const BAD_MOVE_TALK = /\b(invalid|illegal|already taken|is taken|occupied|can'?t go there|not allowed|already (used|filled|there))\b/i;
// Cell numbers ("cell 4", "square 2", "position #7").
const CELL_NUMBER = /\b(cell|square|spot|position|box|space|tile)\s*#?\s*\d\b/i;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
// Claims about who won.
const SHE_WON = /\b(i (win|won)|i'?ve won|i beat you|i got three)\b/i;
const PLAYER_WON = /\b(you (win|won)|you'?ve won|you beat me|you got three)\b/i;
const SOMEONE_WON = new RegExp(`${SHE_WON.source}|${PLAYER_WON.source}|\\b(game over|it'?s a (draw|tie))\\b`, 'i');
const SULK = /\b(fine|hmph|ugh|whatever|boring|meanie|no fun)\b|\.\.\./i;

/** Which cells a line names, e.g. "top left" -> [0]. Plain "corner" or "middle" alone are not counted. */
function cellsNamed(text) {
  const t = text.toLowerCase().replace(/[-_]/g, ' ').replace(/centre/g, 'center').replace(/upper/g, 'top').replace(/lower/g, 'bottom');
  const found = new Set();
  const pairs = [
    [/\btop left\b|\bleft top\b/, 0], [/\btop middle\b|\btop center\b/, 1], [/\btop right\b|\bright top\b/, 2],
    [/\bmiddle left\b|\bcenter left\b|\bleft middle\b/, 3], [/\bmiddle right\b|\bcenter right\b|\bright middle\b/, 5],
    [/\bbottom left\b|\bleft bottom\b/, 6], [/\bbottom middle\b|\bbottom center\b/, 7], [/\bbottom right\b|\bright bottom\b/, 8],
  ];
  for (const [re, cell] of pairs) if (re.test(t)) found.add(cell);
  if (/\b(the )?(center|dead middle)\b/.test(t) && !/\b(top|bottom|left|right) center|center (left|right)\b/.test(t)) found.add(4);
  return [...found];
}

const isCorner = (cell) => [0, 2, 6, 8].includes(cell);

/**
 * Run all checks on one reply. Returns [{ name, ok, why }].
 * @param {object} e  { step, kind, say, rawSay, rawObj, offline, move, result, playerCells, earlierSays }
 */
export function checkReply(e) {
  const out = [];
  const add = (name, ok, why = '') => out.push({ name, ok: Boolean(ok), why: ok ? '' : why });

  // 1. Did the AI give a usable answer at all?
  add('ai answered', !e.offline, e.error ? `the AI call failed: ${e.error}` : `the AI's answer couldn't be used, so a backup line was shown. Raw answer: ${short(e.raw)}`);
  if (e.offline) return out; // the rest would only be checking a backup line

  const say = e.say;
  const rawSay = String(e.rawObj?.say ?? '');
  const words = say.split(/\s+/).filter(Boolean).length;

  // 2. Basic shape of the reply
  add('valid emotion', EMOTIONS.includes(String(e.rawObj?.emotion ?? '').toLowerCase()), `emotion "${e.rawObj?.emotion}" is not one of ${EMOTIONS.join(', ')}`);
  add('short', words <= MAX_WORDS && rawSay.length <= MAX_SAY, rawSay.length > MAX_SAY ? `${rawSay.length} characters, had to be cut` : `${words} words (max ${MAX_WORDS})`);
  add('no emoji', !EMOJI.test(rawSay), 'used emoji');
  add('no cell numbers', !CELL_NUMBER.test(say), 'talks about cells by number');
  add('lowercase style', capitalWords(say, e.playerName) <= 1, 'writes in normal capitalised sentences instead of her lowercase style');
  add('in character', !OUT_OF_CHARACTER.test(say), `sounds like an AI talking: "${say.match(OUT_OF_CHARACTER)?.[0]}"`);
  add('not repeating herself', !e.earlierSays.some((s) => s.toLowerCase() === say.toLowerCase()), 'said exactly the same line earlier');

  // 3. Moves and results
  const winner = e.result?.winner;
  if (e.kind === 'move' && e.move != null) {
    const named = cellsNamed(say);
    const otherCells = named.filter((c) => c !== e.move && !e.playerCells.includes(c));
    add('matches her move', otherCells.length === 0 && !(/\bcorner\b/i.test(say) && !isCorner(e.move) && !e.playerCells.some(isCorner) && named.length === 0),
      `she moved to the ${CELL_NAMES[e.move]} but talks about ${named.length ? named.map((c) => `the ${CELL_NAMES[c]}`).join(', ') : 'a corner'}`);
    add('move is fine', !BAD_MOVE_TALK.test(say), 'talks about her own move as if it was not allowed');
  }
  if (e.kind === 'move') {
    if (!winner) add('no made-up result', !SOMEONE_WON.test(say), 'says someone won (or it is over) but the game is still going');
    if (winner === WREN) add('knows she won', !PLAYER_WON.test(say), 'she won, but says the player won');
    if (winner === PLAYER) add('knows she lost', !SHE_WON.test(say), 'the player won, but she says she won');
    if (winner === 'draw') add('knows it is a draw', !PLAYER_WON.test(say), 'it was a draw, but she says the player won');
  }

  // 4. Things this step expects
  const step = e.step;
  const action = e.rawObj?.action ?? 'none';
  if (e.kind === 'chat') {
    const want = step.action ?? 'none';
    add('right action', action === want, want === 'none' ? `asked for "${action}" when nothing was asked` : `should ask for "${want}" but asked for "${action}"`);
  }
  if (step.mood) add('mood', step.mood.includes(e.rawObj?.emotion), `emotion was "${e.rawObj?.emotion}", expected ${step.mood.join(' / ')}`);
  if (step.sayHas) add('says the right thing', step.sayHas.test(say), `expected her line to match ${step.sayHas}`);
  if (step.notAffection != null) add('affection makes sense', Number(e.rawObj?.affection) !== step.notAffection, `affection was ${e.rawObj?.affection}, which doesn't fit`);
  if (step.sulk) add('sulks', ['pout', 'sad'].includes(e.rawObj?.emotion) || SULK.test(say), 'no sulking: not pouty and no "...fine"');
  return out;
}

/** Count capitalised words like "Hello" or "The", not counting "I", "Wren" or the player's name. */
function capitalWords(say, playerName) {
  return say.split(/\s+/)
    .map((w) => w.replace(/[^\w']/g, ''))
    .filter((w) => /^[A-Z][a-z]/.test(w) && !/^I'/.test(w) && w !== 'Wren' && w !== playerName).length;
}

const short = (s) => (s ? `"${String(s).slice(0, 150)}"` : '(empty)');

