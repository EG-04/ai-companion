// Talks to Ollama running on your own computer (free, no API key).
// Ollama docs: https://github.com/ollama/ollama/blob/main/docs/api.md

export function createOllamaProvider({ url = 'http://localhost:11434', model = 'gemma3:4b', temperature = 0.8, timeoutSeconds = 90 } = {}) {
  return {
    name: `ollama (${model})`,

    /**
     * @param {{ system: string, messages: {role: 'user'|'assistant', content: string}[], schema?: object, onText?: (soFar: string) => void }} req
     *   onText (optional): called again and again with all the text so far, while the model is still writing.
     * @returns {Promise<string>} the model's raw text (should be JSON)
     */
    async reply({ system, messages, schema, onText }) {
      const res = await fetch(`${url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: Boolean(onText), // stream word by word only if someone is listening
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
      if (!onText) {
        const data = await res.json();
        return data.message?.content ?? '';
      }
      // Streaming: Ollama sends one small JSON object per line, each with the next few letters.
      let text = '';
      let leftover = '';
      const read = (line) => {
        if (!line.trim()) return;
        const part = JSON.parse(line);
        if (part.error) throw new Error(`Ollama: ${part.error}`);
        if (part.message?.content) {
          text += part.message.content;
          onText(text);
        }
      };
      const decoder = new TextDecoder();
      for await (const chunk of res.body) {
        const lines = (leftover + decoder.decode(chunk, { stream: true })).split('\n');
        leftover = lines.pop();
        lines.forEach(read);
      }
      read(leftover);
      return text;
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
