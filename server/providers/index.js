// Picks the AI provider named in config.json ("provider": "ollama" | "offline" | "claude").
// To add a new one, write a file with a reply() and check() like ollama.js and add it here.
import { createOllamaProvider } from './ollama.js';
import { createOfflineProvider } from './offline.js';
import { createClaudeProvider } from './claude.js';

export function createProvider(config) {
  switch (config.provider) {
    case 'ollama': return createOllamaProvider(config.ollama);
    case 'offline': return createOfflineProvider();
    case 'claude': return createClaudeProvider(config.claude);
    default: throw new Error(`Unknown provider "${config.provider}" in config.json. Use "ollama", "offline" or "claude".`);
  }
}
