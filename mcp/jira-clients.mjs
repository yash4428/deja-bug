// Jira clients for the standalone MCP server.
// Both implement the same `jira(method, path, body)` contract that src/core.js expects,
// so the MCP server runs exactly the same tested logic as the Forge app.
import { PAST, RECENT_CHANGES, OPEN } from '../scripts/seed-data.mjs';

// ---------- live Jira Cloud (API token, runs as that user) ----------
export function makeRestJira({ site, email, token }) {
  const base = `https://${site.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
  const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
  return async function jira(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return null;
    const text = await res.text();
    if (!res.ok) throw new Error(`Jira ${method} ${path.split('?')[0]} failed (${res.status}): ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
}

// ---------- demo mode: an in-memory Jira loaded with the seed history ----------
// KAN-1..12 are resolved incidents, KAN-13..16 recently shipped changes, KAN-17 the open incident.
const doc = (t) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const PEOPLE = ['Aarav Mehta', 'Meera Iyer', 'Kabir Rao'];

export function makeDemoJira(project = 'KAN') {
  const now = Date.now();
  const day = 86400000;
  const db = new Map();
  let n = 0;
  const add = (summary, comps, desc, opts) => {
    const key = `${project}-${++n}`;
    db.set(key, {
      key,
      fields: {
        summary,
        description: doc(desc),
        components: comps.map((name) => ({ name })),
        issuetype: { name: opts.type },
        status: { name: opts.done ? 'Done' : 'To Do', statusCategory: { key: opts.done ? 'done' : 'new' } },
        priority: { name: opts.priority || 'High' },
        assignee: opts.who ? { displayName: opts.who, accountId: `demo-${opts.who.split(' ')[0].toLowerCase()}` } : null,
        reporter: { displayName: 'On-call bot', accountId: 'demo-bot' },
        created: new Date(opts.at - day).toISOString(),
        statuscategorychangedate: opts.done ? new Date(opts.at).toISOString() : null,
        resolutiondate: opts.done ? new Date(opts.at).toISOString() : null,
        labels: [],
        issuelinks: [],
        comment: { comments: (opts.comments || []).map((t) => ({ author: { displayName: opts.who }, created: new Date(opts.at).toISOString(), body: doc(t) })) },
      },
    });
    return key;
  };
  PAST.forEach(([s, c, d, fix], i) => add(s, c, d, { type: 'Bug', done: true, who: PEOPLE[i % 3], at: now - (40 + i * 9) * day, comments: [fix] }));
  RECENT_CHANGES.forEach(([s, c, d], i) => add(s, c, d, { type: 'Task', done: true, who: PEOPLE[(i + 2) % 3], at: now - (1 + i * 2) * day }));
  add(OPEN[0], OPEN[1], OPEN[2], { type: 'Bug', done: false, priority: 'Highest', at: now });

  const writes = [];
  const text = (i) => JSON.stringify([i.fields.summary, i.fields.description, i.fields.comment]).toLowerCase();

  async function jira(method, path, body) {
    if (method === 'GET' && path.startsWith('/rest/api/3/issue/')) {
      const key = path.split('/')[5].split('?')[0];
      if (!db.has(key)) throw new Error(`Jira GET /rest/api/3/issue/${key} failed (404): Issue does not exist`);
      return structuredClone(db.get(key));
    }
    if (method === 'POST' && path === '/rest/api/3/search/jql') {
      const { jql, maxResults = 50 } = body;
      let res = [...db.values()];
      const not = /issuekey != (\S+)/.exec(jql);
      if (not) res = res.filter((i) => i.key !== not[1]);
      if (jql.includes('statusCategory = Done')) res = res.filter((i) => i.fields.status.statusCategory.key === 'done');
      const notIn = /issuetype not in \(([^)]+)\)/.exec(jql);
      if (notIn) res = res.filter((i) => !notIn[1].includes(i.fields.issuetype.name));
      const isType = /issuetype = "([^"]+)"/.exec(jql);
      if (isType) res = res.filter((i) => i.fields.issuetype.name === isType[1]);
      const since = /statusCategoryChangedDate >= -(\d+)d/.exec(jql);
      if (since) res = res.filter((i) => Date.parse(i.fields.statuscategorychangedate) >= now - since[1] * day);
      const comp = /component in \(([^)]+)\)/.exec(jql);
      if (comp) {
        const names = comp[1].split(',').map((s) => s.trim().replace(/"/g, ''));
        res = res.filter((i) => i.fields.components.some((c) => names.includes(c.name)));
      }
      const txt = /text ~ "([^"]+)"/.exec(jql);
      if (txt) {
        const words = txt[1].toLowerCase().split(/\s+/);
        res = res.filter((i) => words.some((w) => text(i).includes(w)));
      }
      return { issues: res.slice(0, maxResults).map((i) => structuredClone(i)) };
    }
    if (method === 'POST' && /\/comment$/.test(path)) { writes.push({ method, path, body }); return { id: String(writes.length) }; }
    if (method === 'PUT' || path === '/rest/api/3/issueLink') { writes.push({ method, path, body }); return null; }
    throw new Error(`Demo Jira does not support ${method} ${path}`);
  }
  jira.writes = writes;
  return jira;
}
