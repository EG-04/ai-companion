// npm run wren-test
//
// Plays a set of scripted conversations and games with Wren using the AI in config.json
// (Ollama by default), checks every reply with simple rules, and writes a report to the
// "reports" folder. Your real Wren memory (data/memory.json) is not touched.
//
// Only run some scenarios:  npm run wren-test -- --only gift
// (matches scenario names in tools/wren-test/scenarios.js, case doesn't matter)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProvider } from '../../server/providers/index.js';
import { SCENARIOS } from './scenarios.js';
import { runScenarios, summarize } from './runner.js';
import { buildReport } from './report.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8'));

const onlyAt = process.argv.indexOf('--only');
const only = onlyAt > 0 ? String(process.argv[onlyAt + 1] ?? '').toLowerCase() : '';
const scenarios = only ? SCENARIOS.filter((s) => s.name.toLowerCase().includes(only)) : SCENARIOS;
if (!scenarios.length) {
  console.log(`No scenario name contains "${only}". Names: ${SCENARIOS.map((s) => s.name).join(', ')}`);
  process.exit(1);
}

if (config.provider === 'offline') {
  console.log('config.json says "offline", so there is no AI to test. Set "provider" to "ollama" first.');
  process.exit(1);
}
const provider = createProvider(config);

// Make sure the AI is there before spending minutes on it.
try {
  const problem = await provider.check();
  if (problem) {
    console.log(`\n  ! ${problem}\n`);
    process.exit(1);
  }
} catch {
  console.log('\n  ! Could not reach Ollama. Open the Ollama app (or run "ollama serve"), then try again.\n');
  process.exit(1);
}

const total = scenarios.reduce((t, s) => t + s.steps.filter((st) => st.say != null || st.move != null || st.gift).length, 0);
console.log(`\n  Testing Wren with ${provider.name}: ${scenarios.length} scenarios, about ${total} replies.`);
console.log('  On a laptop CPU this takes a few minutes. The first reply is slowest while the model loads.\n');

const startedAt = new Date();
let n = 0;
let lastScenario = null;
const entries = await runScenarios({
  provider,
  scenarios,
  onReply(e) {
    if (e.scenario !== lastScenario) console.log(`  ${(lastScenario = e.scenario)}`);
    n++;
    const mark = e.failed.length ? `!! ${e.failed.map((c) => c.name).join(', ')}` : 'ok';
    console.log(`    [${n}/~${total}] ${mark.padEnd(4)}  "${e.say}"  (${(e.ms / 1000).toFixed(1)} s)`);
  },
});
const minutes = (Date.now() - startedAt) / 60000;

const stamp = startedAt.toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
const dir = path.join(root, 'reports');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `wren-test-${stamp}.md`);
const report = buildReport(entries, { providerName: provider.name, startedAt, minutes });
fs.writeFileSync(file, report);
fs.writeFileSync(path.join(dir, 'wren-test-latest.md'), report);

const s = summarize(entries);
console.log(`\n  Pass rate: ${s.passRate}%  (${s.cleanReplies} of ${s.replies} replies had no problems)`);
console.log(`  Report saved to: ${path.relative(process.cwd(), path.join(dir, 'wren-test-latest.md'))}`);
console.log(`  (a copy with the date is in the same folder)\n`);
