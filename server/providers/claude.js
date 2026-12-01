// Placeholder for using the Claude API instead of Ollama later.
//
// When you're ready:
//   1. Get an API key from https://console.anthropic.com
//   2. Put it in an environment variable called ANTHROPIC_API_KEY
//      (never in config.json, never in the browser code)
//   3. Fill in reply() below, set "provider": "claude" in config.json
//
// reply() must take the same input as the Ollama provider and return the model's text.

export function createClaudeProvider({ model } = {}) {
  return {
    name: `claude (${model || 'not set up'})`,
    async reply() {
      throw new Error('The Claude provider is not set up yet. See server/providers/claude.js.');
    },
    async check() {
      if (!process.env.ANTHROPIC_API_KEY) return 'ANTHROPIC_API_KEY is not set, and the Claude provider is not written yet.';
      return 'The Claude provider is not written yet. See server/providers/claude.js.';
    },
  };
}
