// No AI at all: Wren uses her backup lines and the code picks her moves.
// Handy for testing the game without Ollama running.

export function createOfflineProvider() {
  return {
    name: 'offline (backup lines only)',
    async reply() {
      return ''; // empty reply -> companion.js falls back to backup lines
    },
    async check() {
      return null;
    },
  };
}
