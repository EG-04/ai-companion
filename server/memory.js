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

export class Memory {
  constructor(file, keepRecent = 20) {
    this.file = path.resolve(file);
    this.keepRecent = keepRecent;
    this.data = this.#load();
  }

  #load() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { ...DEFAULT(), ...saved, score: { ...DEFAULT().score, ...saved.score } };
    } catch {
      return DEFAULT(); // no file yet, or it was broken: start fresh
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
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
export function findName(text) {
  const m = /\b(?:my name is|my name's|call me|i am called|i'm called|im called|name'?s)\s+([a-z][a-z'-]{0,19})/i.exec(text);
  if (!m) return null;
  const name = m[1];
  if (/^(not|no|a|an|the|just|so|very|really)$/i.test(name)) return null;
  return name[0].toUpperCase() + name.slice(1);
}
