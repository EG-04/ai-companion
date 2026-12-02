// Plays the scenarios through Wren's real code (server/companion.js + server/personality.js)
// and checks every reply. Nothing here draws anything or touches your real memory file.

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { Companion, parseJson, cleanReply } from '../../server/companion.js';
import { Memory } from '../../server/memory.js';
import * as T from '../../shared/tictactoe.js';
import { checkReply } from './checks.js';

/** Turn 'XX.OO....' into a board array. */
export function boardFrom(text) {
  const board = [...text].map((c) => (c === 'X' ? T.PLAYER : c === 'O' ? T.WREN : ''));
  if (board.length !== 9) throw new Error(`Board "${text}" must have 9 characters`);
  return board;
}

/**
 * @param {{ provider: object, scenarios: object[], onReply?: Function }} opts
 * @returns {Promise<object[]>} one entry per Wren reply, with its checks
 */
export async function runScenarios({ provider, scenarios, onReply = () => {} }) {
  // Wrap the provider so we can see the AI's raw answer and how long it took.
  let calls = [];
  const watched = {
    name: provider.name,
    async reply(req) {
      const started = Date.now();
      const call = { raw: '', ms: 0, error: null };
      calls.push(call);
      try {
        call.raw = await provider.reply(req);
        return call.raw;
      } catch (err) {
        call.error = err.message;
        throw err;
      } finally {
        call.ms = Date.now() - started;
      }
    },
  };

  const entries = [];
  for (const scenario of scenarios) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wren-test-'));
    const memory = new Memory(path.join(dir, 'memory.json'));
    // skill 1: Wren always plays her best move, so the scripted games end the same way every run.
    const wren = new Companion({ provider: watched, memory, skill: 1, log: () => {} });
    const earlierSays = [];

    for (const step of scenario.steps) {
      if (step.board) wren.game = { board: boardFrom(step.board), first: step.first === 'O' ? T.WREN : T.PLAYER };

      let kind, did, res;
      calls = [];
      if (step.say != null) {
        kind = 'chat';
        did = `says: "${step.say}"`;
        res = await wren.chat(step.say);
      } else if (step.move != null) {
        kind = 'move';
        const { board } = wren.game;
        if (T.getResult(board)) continue; // the game already ended, nothing to click
        const cell = step.move === 'any' ? T.emptyCells(board)[0] : step.move;
        did = `puts X in the ${T.CELL_NAMES[cell]}`;
        res = await wren.playerMove(cell);
      } else if (step.gift) {
        kind = 'gift';
        did = 'gives Wren the pinwheel prize';
        res = await wren.giveGift();
      } else {
        continue;
      }
      if (!calls.length) continue; // no AI call happened (e.g. a rejected move), nothing to check

      const call = calls[0];
      const rawObj = parseJson(call.raw);
      const first = cleanReply(rawObj); // exactly what the game would make of the AI's first answer
      const board = res.game.board;
      const entry = {
        scenario: scenario.name,
        step,
        kind,
        did,
        say: first.say || res.wren.say,
        emotion: first.emotion,
        offline: Boolean(call.error) || !first.say,
        followUp: calls.length > 1 ? res.wren.say : null, // e.g. a rematch started and Wren moved first
        error: call.error,
        raw: call.raw,
        rawObj,
        ms: calls.reduce((t, c) => t + c.ms, 0),
        aiCalls: calls.length,
        move: res.wren.move,
        result: res.game.result,
        board,
        playerName: memory.data.playerName,
        playerCells: board.flatMap((v, i) => (v === T.PLAYER ? [i] : [])),
        earlierSays: [...earlierSays],
        friendship: res.memory.friendship,
      };
      entry.checks = checkReply(entry);
      entry.failed = entry.checks.filter((c) => !c.ok);
      entries.push(entry);
      if (!entry.offline) earlierSays.push(entry.say);
      onReply(entry);
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return entries;
}

/** Totals for the report. */
export function summarize(entries) {
  const checks = entries.flatMap((e) => e.checks);
  const passed = checks.filter((c) => c.ok).length;
  const byCheck = {};
  for (const c of checks) {
    byCheck[c.name] ??= { passed: 0, total: 0 };
    byCheck[c.name].total++;
    if (c.ok) byCheck[c.name].passed++;
  }
  const times = entries.map((e) => e.ms);
  return {
    replies: entries.length,
    cleanReplies: entries.filter((e) => !e.failed.length).length,
    checks: checks.length,
    passed,
    passRate: checks.length ? Math.round((passed / checks.length) * 100) : 0,
    byCheck,
    aiCalls: entries.reduce((t, e) => t + e.aiCalls, 0),
    avgSeconds: times.length ? times.reduce((a, b) => a + b, 0) / times.length / 1000 : 0,
    slowestSeconds: times.length ? Math.max(...times) / 1000 : 0,
  };
}
