// The web server. Run it with:  npm start
// It serves the page in public/ and a small API the page talks to.
// The AI is only ever called from here, so no keys or model details reach the browser.

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProvider } from './providers/index.js';
import { Memory } from './memory.js';
import { Companion } from './companion.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));
if (process.argv.includes('--offline')) config.provider = 'offline'; // npm run offline
const port = Number(process.env.PORT) || config.port || 3000;

const provider = createProvider(config);
const memory = new Memory(path.resolve(root, config.memoryFile), config.recentMessagesToRemember);
const wren = new Companion({ provider, memory, skill: config.wrenSkill });

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));

// One thing at a time: Wren can't think about two messages at once.
function handle(fn) {
  return async (req, res) => {
    if (wren.busy) return res.status(409).json({ error: 'Wren is still thinking.' });
    wren.busy = true;
    try {
      res.json(await fn(req));
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Something went wrong on the server. Check the terminal window.' });
    } finally {
      wren.busy = false;
    }
  };
}

app.get('/api/hello', handle(async () => ({ ...wren.hello(), provider: provider.name })));
app.post('/api/move', handle((req) => wren.playerMove(req.body?.cell)));
app.post('/api/chat', handle((req) => wren.chat(req.body?.text)));
app.post('/api/new-game', handle(() => wren.newGame()));
app.post('/api/gift', handle(() => wren.giveGift()));
app.post('/api/forget', handle(async () => wren.forget()));

app.listen(port, async () => {
  console.log(`\n  Wren is awake at  http://localhost:${port}\n  AI: ${provider.name}\n`);
  if (config.provider === 'offline') return console.log('  Offline mode: no AI, Wren uses her backup lines.\n');
  try {
    const problem = await provider.check();
    if (problem) console.log(`  ! ${problem}\n    Wren will use her backup lines until this is fixed.\n`);
    else console.log('  AI is ready.\n');
  } catch {
    console.log('  ! Could not reach the AI. Is Ollama running? (Open the Ollama app, or run "ollama serve".)\n    Wren will use her backup lines until it is.\n');
  }
});
