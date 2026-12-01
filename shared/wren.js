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
