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
const config = readConfig(path.join(root, 'config.json'));
if (process.argv.includes('--offline')) config.provider = 'offline'; // npm run offline
const port = Number(process.env.PORT) || config.port || 3000;

const provider = createProvider(config);
const memory = new Memory(path.resolve(root, config.memoryFile || 'data/memory.json'), config.recentMessagesToRemember || 20);
const wren = new Companion({ provider, memory, skill: config.wrenSkill });

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(root, 'public')));
app.use('/shared', express.static(path.join(root, 'shared')));

// One thing at a time: Wren can't think about two messages at once.
//
// Two ways to answer:
// - Normal: one JSON object at the end (simple; what a Godot front end or curl gets).
// - Streaming, if the page asks with the header "Accept: application/x-ndjson": one JSON object
//   per line as things happen ({"board":...} when Wren moves, {"say":"..."} as her line grows
//   word by word), and finally {"done": <the normal answer>} or {"error": "..."}.
function handle(fn) {
  return async (req, res) => {
    if (wren.busy) return res.status(409).json({ error: 'Wren is still thinking.' });
    const streaming = String(req.get('accept') ?? '').includes('application/x-ndjson');
    const send = (obj) => res.write(JSON.stringify(obj) + '\n');
    wren.busy = true;
    if (streaming) {
      res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.flushHeaders();
      wren.onProgress = send;
    }
    try {
      const data = await fn(req);
      if (streaming) res.end(JSON.stringify({ done: data }) + '\n');
      else res.json(data);
    } catch (err) {
      console.error(err);
      const error = 'Something went wrong on the server. Check the terminal window.';
      if (streaming) res.end(JSON.stringify({ error }) + '\n');
      else res.status(500).json({ error });
    } finally {
      wren.busy = false;
      wren.onProgress = null;
    }
  };
}

app.get('/api/hello', handle(async () => ({ ...wren.hello(), provider: provider.name })));
app.post('/api/move', handle((req) => wren.playerMove(req.body?.cell)));
app.post('/api/chat', handle((req) => wren.chat(req.body?.text)));
app.post('/api/new-game', handle(() => wren.newGame()));
app.post('/api/gift', handle(() => wren.giveGift()));
app.post('/api/forget', handle(async () => wren.forget()));

app.listen(port, async (err) => {
  if (err) {
    // Express 5 hands startup errors to this function instead of crashing.
    if (err.code === 'EADDRINUSE') {
      console.error(`\n  ! Port ${port} is already in use. Is Wren already running in another window?\n    Close that window, or change "port" in config.json (for example to 3001).\n`);
    } else {
      console.error(`\n  ! Could not start the server: ${err.message}\n`);
    }
    process.exit(1);
  }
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

/** Read config.json, with a plain message if it's missing or has a typo (an easy mistake when editing it). */
function readConfig(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    console.error(`\n  ! Could not read config.json: ${err.message}`);
    console.error('    Check for a missing comma or quote near where you last edited it.\n');
    process.exit(1);
  }
}
