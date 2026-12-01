// Writes the test results as a readable Markdown file.

import { summarize } from './runner.js';

const WORST_TO_SHOW = 8;

export function buildReport(entries, { providerName, startedAt, minutes }) {
  const s = summarize(entries);
  const lines = [];
  const push = (...l) => lines.push(...l);

  push(
    '# Wren personality test',
    '',
    `Run on ${startedAt.toLocaleString()} with ${providerName}. Took ${minutes.toFixed(1)} minutes.`,
    '',
    '<!-- Copy from here down to "Full transcript" and paste it back to Claude. -->',
    '',
    '## Summary',
    '',
    `- **Pass rate: ${s.passRate}%** (${s.passed} of ${s.checks} checks passed)`,
    `- Replies with no problems: ${s.cleanReplies} of ${s.replies}`,
    `- AI calls: ${s.aiCalls}, about ${s.avgSeconds.toFixed(1)} s per reply on average, slowest ${s.slowestSeconds.toFixed(1)} s`,
    '',
    '| Check | Passed |',
    '| --- | --- |',
    ...Object.entries(s.byCheck)
      .sort(([, a], [, b]) => a.passed / a.total - b.passed / b.total)
      .map(([name, c]) => `| ${name} | ${c.passed}/${c.total}${c.passed < c.total ? ' ⚠' : ''} |`),
    '',
  );

  const worst = entries.filter((e) => e.failed.length).sort((a, b) => b.failed.length - a.failed.length).slice(0, WORST_TO_SHOW);
  push('## Worst examples', '');
  if (!worst.length) push('None. Every reply passed every check.', '');
  worst.forEach((e, i) => {
    push(
      `### ${i + 1}. ${e.scenario}${e.step.about ? ` (${e.step.about})` : ''}`,
      '',
      `- Player ${e.did}`,
      `- Wren: ${quote(e)}`,
      ...e.failed.map((c) => `- ❌ **${c.name}**: ${c.why}`),
      '',
    );
  });

  push('## Full transcript', '');
  let current = null;
  for (const e of entries) {
    if (e.scenario !== current) {
      current = e.scenario;
      push('', `### ${current}`, '');
    }
    push(`- Player ${e.did}`);
    push(`  - ${e.failed.length ? '❌' : '✅'} Wren: ${quote(e)} _(${(e.ms / 1000).toFixed(1)} s)_`);
    if (e.followUp) push(`  - then a new game started and Wren said: "${e.followUp}"`);
    for (const c of e.failed) push(`  - ${c.name}: ${c.why}`);
  }
  push('');
  return lines.join('\n');
}

function quote(e) {
  if (e.offline) return `_(no usable AI answer, backup line "${e.say}")_`;
  const o = e.rawObj ?? {};
  const extras = [`${o.emotion}`, `affection ${o.affection}`];
  if (o.action && o.action !== 'none') extras.push(`action ${o.action}`);
  return `"${e.say}" (${extras.join(', ')})`;
}
