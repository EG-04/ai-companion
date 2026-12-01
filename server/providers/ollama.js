// Talks to Ollama running on your own computer (free, no API key).
// Ollama docs: https://github.com/ollama/ollama/blob/main/docs/api.md

export function createOllamaProvider({ url = 'http://localhost:11434', model = 'gemma3:4b', temperature = 0.8, timeoutSeconds = 90 } = {}) {
  return {
    name: `ollama (${model})`,

    /**
     * @param {{ system: string, messages: {role: 'user'|'assistant', content: string}[], schema?: object }} req
     * @returns {Promise<string>} the model's raw text (should be JSON)
     */
    async reply({ system, messages, schema }) {
      const res = await fetch(`${url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          format: schema ?? 'json', // ask Ollama to only produce JSON in this shape
          keep_alive: '30m',        // keep the model loaded so replies stay fast
          options: { temperature, num_predict: 150 },
          messages: [{ role: 'system', content: system }, ...messages],
        }),
        signal: AbortSignal.timeout(timeoutSeconds * 1000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new Error(`Ollama answered ${res.status}: ${body.slice(0, 200)}`);
      }
      const data = await res.json();
      return data.message?.content ?? '';
    },

    /** Quick check used at startup so the console can tell you if Ollama isn't running. */
    async check() {
      const res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return `Something answered at ${url}, but it doesn't look like Ollama (status ${res.status}).`;
      const { models = [] } = await res.json();
      const names = models.map((m) => m.name);
      if (!names.some((n) => n === model || n === `${model}:latest`)) {
        return `Ollama is running, but the model "${model}" isn't downloaded. Run: ollama pull ${model}`;
      }
      return null;
    },
  };
}
