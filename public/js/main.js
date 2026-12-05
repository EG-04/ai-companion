// The page's game flow: buttons, typing, clicks -> server -> renderer.
// It never decides what Wren says or which move is legal on its own;
// the server does that (using shared/tictactoe.js). This file only
// checks the player's click early so the X can appear without waiting.

import { isLegalMove, applyMove, getResult, PLAYER } from '/shared/tictactoe.js';
import { createRenderer2D } from './renderer2d.js';
import { createPokeCounter, POKE_LINES } from '/shared/wren.js';

const view = createRenderer2D();
const $ = (id) => document.getElementById(id);

let state = null; // last answer from the server
let providerName = 'the AI on your computer';
let busy = false;

/**
 * Ask the server something. It streams its answer back one line at a time:
 * {"board"} as soon as Wren moves, {"say"} as her line grows word by word,
 * then {"done"} with the full answer (which is what this returns).
 */
async function call(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Server answered ${res.status}`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) {
      if (!line.trim()) continue;
      const news = JSON.parse(line);
      if (news.error) throw new Error(news.error);
      if (news.done) return news.done;
      if (news.board) view.drawBoard(news.board, getResult(news.board));
      if (news.say) view.sayLive(news.say);
    }
  }
  throw new Error('The server stopped before Wren finished talking.');
}

function statusText(game) {
  const r = game.result;
  if (busy) return 'Wren is thinking…';
  if (!r) return "Your turn. You're X.";
  return r.winner === 'X' ? 'You win!' : r.winner === 'O' ? 'Wren wins.' : "It's a draw.";
}

/** Show a server answer on screen. */
function show(data) {
  const before = state?.memory.friendship ?? data.memory.friendship;
  state = data;
  const { game, memory, wren } = data;

  view.drawBoard(game.board, game.result);
  if (wren?.say) view.say(wren.say, wren.emotion);
  view.setFriendship(memory.friendship, memory.maxFriendship);
  if (memory.friendship > before) view.hearts();
  if (data.giftUsed) setTimeout(() => view.hearts(), 900);
  view.showGift(memory.gift);

  $('give').hidden = !(game.result && memory.gift === 'none');
  if (data.provider) providerName = data.provider;
  $('foot').textContent = wren?.offline
    ? "Wren couldn't reach her AI, so she's using backup lines. Is Ollama running?"
    : `Wren's lines come from ${providerName}.`;
  $('foot').classList.toggle('offline', Boolean(wren?.offline));
  setBusy(false);
}
function setBusy(on) {
  busy = on;
  $('say').disabled = on;
  $('send').disabled = on;
  $('reset').disabled = on;
  $('give').disabled = on;
  view.setBoardClickable(!on && state && !state.game.result && state.game.turn === PLAYER);
  if (state) view.setStatus(statusText(state.game));
}

async function act(path, body) {
  if (busy) return;
  clearTimeout(sulkTimer); // a real answer is coming; don't let a late "...fine." cover it
  setBusy(true);
  view.showThinking();
  try {
    show(await call(path, body));
  } catch (err) {
    // Put the board back the way the server has it (the X we drew early may not have counted).
    if (state) view.drawBoard(state.game.board, state.game.result);
    view.say("...huh? my head's all fuzzy. (" + err.message + ')', 'sad');
    setBusy(false);
  }
}

view.onCellClick((cell) => {
  if (busy || !state) return;
  const { board, first } = state.game;
  if (!isLegalMove(board, cell, PLAYER, first)) return; // not your turn, or taken
  view.drawBoard(applyMove(board, cell, PLAYER, first)); // draw the X right away
  view.hidePlayerLine(); // so Wren's next line isn't read as an answer to your old message
  act('/api/move', { cell });
});

$('talk').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('say').value.trim();
  if (!text || busy) return;
  $('say').value = '';
  view.showPlayerLine(text);
  act('/api/chat', { text });
});

$('reset').addEventListener('click', () => { view.hidePlayerLine(); act('/api/new-game', {}); });
$('give').addEventListener('click', () => { $('give').hidden = true; act('/api/gift', {}); });
$('forget').addEventListener('click', () => {
  if (confirm('Make Wren forget your name, the score and her friendship with you?')) act('/api/forget', {});
});

// Poke Wren too many times and she sulks. Just for fun: no AI call, no friendship change.
const pokes = createPokeCounter();
const pickLine = (list) => list[Math.floor(Math.random() * list.length)];
let sulkTimer = 0;
view.onWrenPoke(() => {
  if (busy || !state) return; // she's thinking: leave her be
  view.squish();
  if (!pokes.poke(Date.now())) return;
  view.say(pickLine(POKE_LINES.annoyed), 'pout');
  clearTimeout(sulkTimer);
  sulkTimer = setTimeout(() => { if (!busy) view.say(pickLine(POKE_LINES.fine), 'pout'); }, 1800);
});

// Start: say hello
view.setEmotion('smug');
act('/api/hello');
