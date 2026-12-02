// Facts about Wren that both the browser and the server need.
// Keep this free of any drawing code: a future 3D version (Godot etc.)
// can use the same list of emotions and map each one to an animation.

/** Wren's facial expressions. The AI must pick one of these; anything else becomes 'neutral'. */
export const EMOTIONS = ['neutral', 'happy', 'smug', 'pout', 'surprised', 'thinking', 'sad'];

/** Things the AI may ask the game to do. The game decides whether they are allowed. */
export const ACTIONS = ['none', 'new_game', 'use_gift'];

/** Friendship meter goes from 0 to this many hearts. */
export const MAX_FRIENDSHIP = 5;

/** Longest line Wren may say (characters). Longer replies get cut at a sentence end. */
export const MAX_SAY = 160;

// ---- Little touches that don't need the AI (they work the same in a 3D version) ----

/** How far Wren's eyes may move from the middle when she looks at the cursor. */
export const MAX_LOOK = 3;

/**
 * Where Wren's eyes should point. `dx, dy` is the cursor's distance from her face.
 * Returns a small offset { x, y } in the same direction, never longer than `max`.
 * (In 3D the same idea turns her head or eyes towards the mouse.)
 */
export function lookOffset(dx, dy, max = MAX_LOOK) {
  const dist = Math.hypot(dx, dy);
  if (!Number.isFinite(dist) || dist === 0) return { x: 0, y: 0 };
  const reach = Math.min(1, dist / 120) * max; // close to her face: small move, far away: full move
  return { x: (dx / dist) * reach, y: (dy / dist) * reach };
}

/** What Wren says when you keep poking her. */
export const POKE_LINES = { annoyed: ['stop that.', 'hey. quit it.', 'stop poking me.'], fine: ['...fine.'] };

/**
 * Counts clicks on Wren. Poke her `limit` times within `windowMs` and poke() returns true
 * once (time to sulk), then the count starts over.
 */
export function createPokeCounter({ limit = 4, windowMs = 2000 } = {}) {
  let times = [];
  return {
    poke(now) {
      times = times.filter((t) => now - t < windowMs);
      times.push(now);
      if (times.length < limit) return false;
      times = [];
      return true;
    },
  };
}
