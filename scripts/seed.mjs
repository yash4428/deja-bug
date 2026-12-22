// Seeds a Jira project with a realistic incident history for the Déjà Bug demo.
// Usage (in your own terminal; the token never leaves your machine):
//   export JIRA_SITE=yoursite.atlassian.net JIRA_EMAIL=you@x.com JIRA_TOKEN=... JIRA_PROJECT=SHOP
//   optional: export JIRA_ASSIGNEES=accountId1,accountId2   (round-robin owners for past incidents)
//   node scripts/seed.mjs
const { JIRA_SITE, JIRA_EMAIL, JIRA_TOKEN, JIRA_PROJECT } = process.env;
if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_TOKEN || !JIRA_PROJECT) {
  console.error('Set JIRA_SITE, JIRA_EMAIL, JIRA_TOKEN and JIRA_PROJECT first.');
  process.exit(1);
}
const ASSIGNEES = (process.env.JIRA_ASSIGNEES || '').split(',').map((s) => s.trim()).filter(Boolean);
const AUTH = 'Basic ' + Buffer.from(`${JIRA_EMAIL}:${JIRA_TOKEN}`).toString('base64');
const BASE = `https://${JIRA_SITE.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;

async function jira(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: AUTH, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const doc = (...paras) => ({ type: 'doc', version: 1, content: paras.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

import { PAST, RECENT_CHANGES, OPEN } from './seed-data.mjs';

async function ensureComponents(names) {
  const existing = await jira('GET', `/rest/api/3/project/${JIRA_PROJECT}/components`).catch(() => []);
  const have = new Set(existing.map((c) => c.name));
  for (const n of names) {
    if (have.has(n)) continue;
    try { await jira('POST', '/rest/api/3/component', { name: n, project: JIRA_PROJECT }); console.log('component', n); }
    catch (e) { console.warn(`Could not create component ${n} (team-managed projects don't support components; matching will use text only).`); return false; }
  }
  return true;
}

async function issueTypeId(preferred) {
  const p = await jira('GET', `/rest/api/3/project/${JIRA_PROJECT}`);
  const types = p.issueTypes || [];
  for (const name of preferred) {
    const t = types.find((x) => x.name.toLowerCase() === name.toLowerCase() && !x.subtask);
    if (t) return t.id;
  }
  return types.find((x) => !x.subtask)?.id;
}

async function create(summary, comps, description, typeId, useComps, assignee) {
  const fields = { project: { key: JIRA_PROJECT }, summary, issuetype: { id: typeId }, description: doc(description) };
  if (useComps) fields.components = comps.map((name) => ({ name }));
  if (assignee) fields.assignee = { accountId: assignee };
  const r = await jira('POST', '/rest/api/3/issue', { fields });
  return r.key;
}

async function close(key) {
  const { transitions } = await jira('GET', `/rest/api/3/issue/${key}/transitions`);
  const done = transitions.find((t) => t.to?.statusCategory?.key === 'done');
  if (!done) return console.warn(`No Done transition for ${key}`);
  await jira('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: done.id } });
}

const allComps = [...new Set([...PAST, ...RECENT_CHANGES, OPEN].flatMap((x) => x[1]))];
const useComps = await ensureComponents(allComps);
const bugType = await issueTypeId(['Bug', 'Incident', 'Task']);
const taskType = await issueTypeId(['Task', 'Story']);

let i = 0;
for (const [summary, comps, desc, fix] of PAST) {
  const key = await create(summary, comps, desc, bugType, useComps, ASSIGNEES[i++ % (ASSIGNEES.length || 1)]);
  await jira('POST', `/rest/api/3/issue/${key}/comment`, { body: doc(fix) });
  await close(key);
  console.log('past incident', key, summary);
}
for (const [summary, comps, desc] of RECENT_CHANGES) {
  const key = await create(summary, comps, desc, taskType, useComps, ASSIGNEES[i++ % (ASSIGNEES.length || 1)]);
  await close(key);
  console.log('recent change', key, summary);
}
const openKey = await create(OPEN[0], OPEN[1], OPEN[2], bugType, useComps);
console.log(`\nOpen incident for the demo: ${openKey}  ->  ${BASE}/browse/${openKey}`);
