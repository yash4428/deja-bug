#!/usr/bin/env node
// Runs the Déjà Bug triage workflow end to end through a real MCP client -> server connection.
// It follows the same steps the Rovo agent's prompt prescribes (context, similar, changes, owner,
// brief, approval, post), so you can see the tools work without a Rovo-enabled site.
//
//   node scripts/agent-demo.mjs            demo data (in-memory Jira), incident KAN-17
//   node scripts/agent-demo.mjs SHOP-17    live Jira (set JIRA_SITE, JIRA_EMAIL, JIRA_TOKEN)
//   add --yes to approve posting the brief without the prompt
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const live = args.some((a) => /^[A-Z][A-Z0-9_]+-\d+$/i.test(a));
const issueKey = (args.find((a) => /^[A-Z][A-Z0-9_]+-\d+$/i.test(a)) || 'KAN-17').toUpperCase();
const autoYes = args.includes('--yes');
const slow = args.includes('--slow');

const c = { dim: (s) => `\x1b[2m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m`, blue: (s) => `\x1b[38;5;75m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`, red: (s) => `\x1b[31m${s}\x1b[0m`, yellow: (s) => `\x1b[33m${s}\x1b[0m` };
const pause = (ms) => (slow ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

const server = fileURLToPath(new URL('../mcp/server.mjs', import.meta.url));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: live ? [server] : [server, '--demo'],
  env: { ...process.env },
  stderr: 'ignore',
});
const client = new Client({ name: 'deja-bug-agent-demo', version: '1.0.0' });
await client.connect(transport);

const { tools } = await client.listTools();
console.log(c.b(`Connected to MCP server "deja-bug" (${live ? 'live Jira' : 'demo data'}): ${tools.length} tools`));
for (const t of tools) console.log(c.dim(`  • ${t.name}`));
console.log(`\n${c.b('You:')} Triage ${issueKey}\n`);
await pause(800);

async function call(name, extra = {}) {
  const shown = JSON.stringify({ issueKey, ...extra });
  process.stdout.write(c.blue(`→ ${name}`) + c.dim(`(${shown.length > 70 ? shown.slice(0, 69) + '…}' : shown})`) + '\n');
  await pause(500);
  const r = await client.callTool({ name, arguments: { issueKey, ...extra } });
  if (r.isError) throw new Error(r.content[0].text);
  return r.structuredContent;
}

const ctx = await call('get-incident-context');
console.log(`  ${ctx.key} · ${ctx.priority} · ${ctx.summary}`);
console.log(c.dim(`  keywords: ${ctx.keywords.slice(0, 8).join(', ')}`));

const sim = await call('find-similar-incidents');
for (const s of sim.similar.slice(0, 3)) {
  console.log(`  ${c.green(s.key)} match ${s.similarity} · ${s.summary}`);
}
const top = sim.similar[0];
if (top?.howItWasFixed) console.log(c.dim(`  fix on ${top.key}: ${top.howItWasFixed.text.slice(0, 110)}…`));

const ch = await call('get-recent-changes', { days: 14 });
const risk = { high: c.red('HIGH'), medium: c.yellow('MED '), low: c.dim('low ') };
for (const x of ch.changes.slice(0, 3)) console.log(`  ${risk[x.riskHint]} ${x.key} · ${x.summary}`);

const own = await call('suggest-incident-owner');
const owner = own.candidates[0];
if (owner) console.log(`  ${owner.name}: ${owner.why}`);

const suspect = ch.changes.find((x) => x.riskHint === 'high') || ch.changes[0];
const brief = {
  suspectedCause: top && suspect
    ? `${suspect.key} ("${suspect.summary}") shipped ${suspect.overlapWithIncident.length ? 'and touches ' + suspect.overlapWithIncident.slice(0, 3).join(', ') : 'recently'}; ${top.key} had the same symptoms${top.howItWasFixed ? ' (' + top.howItWasFixed.text.split(/(?<=\.)\s/)[0] + ')' : ''}.`
    : 'No strong match in team history; treat as a new incident.',
  relatedIssueKeys: [top?.key, suspect?.key].filter(Boolean).join(', '),
  suggestedOwner: owner ? `${owner.name} (fixed ${owner.incidents.join(', ')})` : '',
  nextSteps: [suspect && `Roll back ${suspect.key}`, 'Raise pool max and watch pool saturation', owner && `Page ${owner.name}`].filter(Boolean).join('; '),
};

console.log(`\n${c.b('Déjà Bug triage brief')}`);
console.log(`  ${c.b('Likely cause:')} ${brief.suspectedCause}`);
console.log(`  ${c.b('Seen before:')} ${top ? top.key : 'nothing similar'}`);
console.log(`  ${c.b('Suggested owner:')} ${brief.suggestedOwner || 'n/a'}`);
console.log(`  ${c.b('Next steps:')} ${brief.nextSteps}`);

let ok = autoYes;
if (!autoYes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  ok = /^y/i.test(await rl.question(`\nPost this brief to ${issueKey}? (y/N) `));
  rl.close();
} else {
  console.log(`\nPost this brief to ${issueKey}? ${c.green('yes')}`);
}
if (ok) {
  const posted = await call('post-triage-brief', brief);
  console.log(c.green(`✓ comment posted · label deja-bug-triaged: ${posted.label} · linked: ${posted.linked.join(', ') || 'none'}`));
} else {
  console.log(c.dim('Not posted. Nothing was written to Jira.'));
}
await client.close();
