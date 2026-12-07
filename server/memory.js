// Wren's memory: a small JSON file on disk (data/memory.json by default).
// It holds the player's name, the last few chat lines, the score and the friendship level,
// so Wren remembers you after you close the browser or restart the server.
// Delete the file (or press "Forget me" in the page) to start fresh.

import fs from 'node:fs';
import path from 'node:path';
import { MAX_FRIENDSHIP } from '../shared/wren.js';

const DEFAULT = () => ({
  playerName: null,
  friendship: 2,
  score: { player: 0, wren: 0, draw: 0 },
  gift: 'none', // 'none' -> 'given' -> 'used'
  recent: [],   // [{ who: 'player' | 'wren' | 'event', text }]
});

const GIFT_STATES = ['none', 'given', 'used'];
const count = (n) => (Number.isInteger(n) && n >= 0 ? n : 0);

/** Take whatever was in the file and keep only fields that make sense. Anything odd gets the default. */
export function cleanMemory(saved) {
  const out = DEFAULT();
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return out;
  if (typeof saved.playerName === 'string' && saved.playerName.trim()) out.playerName = saved.playerName.trim().slice(0, 20);
  const f = Number(saved.friendship);
  if (Number.isFinite(f)) out.friendship = Math.max(0, Math.min(MAX_FRIENDSHIP, Math.round(f)));
  const sc = saved.score && typeof saved.score === 'object' ? saved.score : {};
  out.score = { player: count(sc.player), wren: count(sc.wren), draw: count(sc.draw) };
  if (GIFT_STATES.includes(saved.gift)) out.gift = saved.gift;
  if (Array.isArray(saved.recent)) {
    out.recent = saved.recent
      .filter((r) => r && ['player', 'wren', 'event'].includes(r.who) && typeof r.text === 'string')
      .map((r) => ({ who: r.who, text: r.text.slice(0, 300) }));
  }
  return out;
}

export class Memory {
  constructor(file, keepRecent = 20, log = console.log) {
    this.file = path.resolve(file);
    this.keepRecent = keepRecent;
    this.log = log;
    this.data = this.#load();
  }

  #load() {
    let text;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch {
      return DEFAULT(); // no file yet: start fresh
    }
    try {
      return cleanMemory(JSON.parse(text.replace(/^\uFEFF/, ''))); // \uFEFF: Notepad sometimes adds this
    } catch {
      // The file is broken (half-written, or edited by hand). Keep a copy so nothing is lost, then start fresh.
      const backup = this.file.replace(/\.json$/i, '') + `.broken-${Date.now()}.json`;
      try { fs.copyFileSync(this.file, backup); } catch { /* best effort */ }
      this.log(`[memory] ${this.file} was broken, so Wren starts fresh. A copy was kept at ${backup}`);
      return DEFAULT();
    }
  }

  /**
   * Write to a temporary file first, then swap it in, so a crash or power cut can't leave
   * a half-written memory file. If saving fails (for example OneDrive or antivirus has the
   * file locked on Windows), log it and keep playing: the next save will try again.
   */
  save() {
    const json = JSON.stringify(this.data, null, 2);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, json);
      try {
        fs.renameSync(tmp, this.file);
      } catch {
        fs.writeFileSync(this.file, json); // Windows can refuse the swap if the file is busy
        fs.rmSync(tmp, { force: true });
      }
      return true;
    } catch (err) {
      this.log(`[memory] could not save ${this.file}: ${err.message}`);
      return false;
    }
  }

  remember(who, text) {
    this.data.recent.push({ who, text: String(text).slice(0, 300) });
    this.data.recent = this.data.recent.slice(-this.keepRecent);
  }

  /** Friendship only changes here, by code, and always stays between 0 and MAX_FRIENDSHIP. */
  changeFriendship(delta) {
    const before = this.data.friendship;
    this.data.friendship = Math.max(0, Math.min(MAX_FRIENDSHIP, before + delta));
    return this.data.friendship - before;
  }

  reset() {
    this.data = DEFAULT();
    this.save();
  }

  /** What the browser is allowed to see. */
  publicView() {
    const { playerName, friendship, score, gift } = this.data;
    return { playerName, friendship, maxFriendship: MAX_FRIENDSHIP, score, gift };
  }
}

/**
 * Spot the player telling Wren their name, e.g. "my name is Sam", "call me Sam", "i'm called Sam".
 * Done in code (not by the AI) so it is reliable. Returns the name or null.
 */
const NOT_NAMES = /^(not|no|a|an|the|just|so|very|really|later|back|when|whenever|if|what|maybe|anything|anytime|by|that|this|it|sometime|crazy|whatever|again|now|soon|please|tomorrow|tonight|fine|good|ok|okay|sorry|sure|here|done|ready|home|going|gonna|bored|tired|happy|sad|hungry|busy|winning|playing)$/i;

export function findName(text) {
  // ’ is the curly apostrophe phones and some keyboards type instead of '
  const m = /\b(?:my name is|my name['’]s|call me|i am called|i['’]?m called|name['’]s)\s+([a-z][a-z'-]{0,19})/i.exec(text)
    // "i'm Ernest" only counts with a capital letter, so "i'm tired" isn't a name.
    ?? /\b[Ii](?:['’]?m| am)\s+([A-Z][a-z'-]{1,19})\b/.exec(text);
  if (!m) return null;
  const name = m[1].replace(/['-]+$/, '');
  if (NOT_NAMES.test(name)) return null;
  return name[0].toUpperCase() + name.slice(1);
}
