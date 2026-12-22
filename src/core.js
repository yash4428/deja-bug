// Déjà Bug — core incident-memory logic.
// Every function takes a `jira(method, path, body)` client so the logic can be
// unit-tested without Forge. See src/jira.js for the Forge implementation.

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

const STOPWORDS = new Set(
  `a an the and or but if then else for to of in on at by with from into over under
  is are was were be been being has have had do does did not no yes this that these those
  it its as since after before during while when where why how what which who whom
  our we us you your they them their there here than too very can could should would will
  just only also some any all each per via about up down out off again more most less
  issue bug error errors fails failing failed failure broken problem incident sev p1 p2 p3
  today morning tonight yesterday since ~ % users user customers customer some many
  returning returns orders order ist utc attempts attempt fail fails logs log started starting shortly release look looks healthy seeing seen getting`.split(/\s+/)
);

const FIX_HINT_RE = /(root cause|rca|fix(ed)?|resolved|rollback|rolled back|revert(ed)?|patch(ed)?|mitigat|workaround|caused by)/i;

export function resolveIssueKey(payload) {
  const raw = (payload?.issueKey || payload?.context?.jira?.issueKey || '').trim().toUpperCase();
  if (!raw) throw new UserError('No issue key given. Open a Jira issue or tell me the key, e.g. SHOP-42.');
  if (!ISSUE_KEY_RE.test(raw)) throw new UserError(`"${raw}" does not look like a Jira issue key (e.g. SHOP-42).`);
  return raw;
}

export class UserError extends Error {}

// ---------- ADF helpers ----------
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  const inner = (node.content || []).map(adfToText).join('');
  const block = ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote'].includes(node.type);
  return block ? inner + '\n' : inner;
}

export function clip(s, n = 400) {
  s = (s || '').replace(/\s+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

// ---------- keyword extraction ----------
export function extractKeywords(text, max = 8) {
  const counts = new Map();
  const tokens = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9_\-\s.]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[.\-]+|[.\-]+$/g, ''))
    .filter((t) => t.length > 2 && !STOPWORDS.has(t) && !/^\d/.test(t));
  tokens.forEach((t, i) => counts.set(t, (counts.get(t) || 0) + 1 + (i < 12 ? 0.5 : 0)));
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([t]) => t);
}

function jqlString(s) {
  return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

// ---------- Jira reads ----------
const SEARCH_FIELDS = ['summary', 'status', 'resolution', 'resolutiondate', 'assignee', 'components',
  'labels', 'issuetype', 'priority', 'updated', 'created', 'statuscategorychangedate', 'comment', 'description'];

async function search(jira, jql, maxResults = 20, fields = SEARCH_FIELDS) {
  const res = await jira('POST', '/rest/api/3/search/jql', { jql, maxResults, fields });
  return res?.issues || [];
}

export async function getIssue(jira, key) {
  return jira('GET', `/rest/api/3/issue/${key}?fields=${SEARCH_FIELDS.join(',')},issuelinks,reporter&expand=renderedFields`);
}

function person(p) {
  return p ? { name: p.displayName, accountId: p.accountId } : null;
}

function comments(issue) {
  return (issue?.fields?.comment?.comments || []).map((c) => ({
    author: c.author?.displayName,
    created: c.created,
    text: clip(adfToText(c.body), 600),
  }));
}

export function pickFixNote(issue) {
  const cs = comments(issue);
  const hinted = [...cs].reverse().find((c) => FIX_HINT_RE.test(c.text));
  const chosen = hinted || cs[cs.length - 1];
  if (chosen) return { text: clip(chosen.text, 400), by: chosen.author };
  const desc = adfToText(issue?.fields?.description);
  const m = desc.split('\n').find((l) => FIX_HINT_RE.test(l));
  return m ? { text: clip(m, 400), by: null } : null;
}

export async function getIncidentContext(jira, key) {
  const issue = await getIssue(jira, key);
  const f = issue.fields;
  return {
    key: issue.key,
    summary: f.summary,
    type: f.issuetype?.name,
    status: f.status?.name,
    priority: f.priority?.name,
    components: (f.components || []).map((c) => c.name),
    labels: f.labels || [],
    created: f.created,
    reporter: person(f.reporter),
    assignee: person(f.assignee),
    description: clip(adfToText(f.description), 1500),
    recentComments: comments(issue).slice(-5),
    links: (f.issuelinks || []).map((l) => {
      const other = l.outwardIssue || l.inwardIssue;
      return { type: l.type?.name, key: other?.key, summary: other?.fields?.summary, status: other?.fields?.status?.name };
    }),
    keywords: extractKeywords(`${f.summary} ${f.summary} ${adfToText(f.description)}`, 14),
  };
}

// ---------- similar incidents ----------
export function scoreCandidate(cand, keywords, components) {
  const text = `${cand.fields.summary} ${adfToText(cand.fields.description)} ${comments(cand).map((c) => c.text).join(' ')}`.toLowerCase();
  const hits = keywords.filter((k) => text.includes(k));
  const candComps = (cand.fields.components || []).map((c) => c.name);
  const compOverlap = candComps.filter((c) => components.includes(c));
  const summaryHits = keywords.filter((k) => (cand.fields.summary || '').toLowerCase().includes(k));
  let score = hits.length * 1 + summaryHits.length * 1.5 + compOverlap.length * 2;
  if (pickFixNote(cand)) score += 1; // incidents with a recorded fix are more useful
  return { score: Math.round(score * 10) / 10, matched: hits, sharedComponents: compOverlap };
}

export async function findSimilarIncidents(jira, key, limit = 5) {
  const ctx = await getIncidentContext(jira, key);
  const kw = ctx.keywords.slice(0, 6);
  const typeFilter = ctx.type ? ` AND issuetype = ${jqlString(ctx.type)}` : "";
  const queries = [];
  if (kw.length) {
    queries.push(`text ~ ${jqlString(kw.join(' '))} AND issuekey != ${key} AND statusCategory = Done${typeFilter} ORDER BY updated DESC`);
  }
  if (ctx.components.length) {
    const comps = ctx.components.map(jqlString).join(', ');
    queries.push(`component in (${comps}) AND issuekey != ${key} AND statusCategory = Done${typeFilter} ORDER BY updated DESC`);
  }
  // Per-keyword fallback for small sites where the combined text query is too strict.
  for (const k of kw.slice(0, 3)) {
    queries.push(`text ~ ${jqlString(k)} AND issuekey != ${key} AND statusCategory = Done${typeFilter} ORDER BY updated DESC`);
  }

  const seen = new Map();
  for (const q of queries) {
    let issues = [];
    try { issues = await search(jira, q, 25); } catch (e) { /* bad component name etc. — skip */ }
    for (const i of issues) if (!seen.has(i.key)) seen.set(i.key, i);
    if (seen.size >= 40) break;
  }

  const ranked = [...seen.values()]
    .map((i) => ({ issue: i, ...scoreCandidate(i, kw, ctx.components) }))
    .filter((r) => r.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ issue, score, matched, sharedComponents }) => ({
      key: issue.key,
      summary: issue.fields.summary,
      type: issue.fields.issuetype?.name,
      status: issue.fields.status?.name,
      resolvedOn: issue.fields.resolutiondate || issue.fields.statuscategorychangedate,
      components: (issue.fields.components || []).map((c) => c.name),
      resolvedBy: person(issue.fields.assignee),
      howItWasFixed: pickFixNote(issue),
      similarity: score,
      matchedTerms: matched,
      sharedComponents,
    }));

  return { incident: { key: ctx.key, summary: ctx.summary, components: ctx.components, keywordsUsed: kw }, similar: ranked };
}

// ---------- owners ----------
export function rankOwners(similar) {
  const tally = new Map();
  for (const s of similar) {
    const people = [s.resolvedBy, s.howItWasFixed?.by ? { name: s.howItWasFixed.by } : null].filter(Boolean);
    const uniq = new Map(people.map((p) => [p.name, p]));
    for (const p of uniq.values()) {
      const t = tally.get(p.name) || { name: p.name, accountId: p.accountId || null, score: 0, incidents: [] };
      t.score += s.similarity;
      if (!t.accountId && p.accountId) t.accountId = p.accountId;
      t.incidents.push(s.key);
      tally.set(p.name, t);
    }
  }
  return [...tally.values()]
    .sort((a, b) => b.score - a.score)
    .map((t) => ({ ...t, score: Math.round(t.score * 10) / 10, why: `Fixed or worked on ${t.incidents.length} similar incident(s): ${t.incidents.join(', ')}` }));
}

export async function suggestOwner(jira, key) {
  const { incident, similar } = await findSimilarIncidents(jira, key, 8);
  return { incident, candidates: rankOwners(similar).slice(0, 3), basedOn: similar.map((s) => s.key) };
}

// ---------- recent changes ----------
export async function recentChanges(jira, key, days = 14) {
  const d = Math.max(1, Math.min(90, parseInt(days, 10) || 14));
  const ctx = await getIncidentContext(jira, key);
  const project = key.split('-')[0];
  const base = `project = ${project} AND issuekey != ${key} AND statusCategory = Done AND statusCategoryChangedDate >= -${d}d AND issuetype not in (Bug)`;
  let scope = 'project';
  let issues = [];
  if (ctx.components.length) {
    try {
      issues = await search(jira, `${base} AND component in (${ctx.components.map(jqlString).join(', ')}) ORDER BY statusCategoryChangedDate DESC`, 15);
      if (issues.length) scope = 'same components';
    } catch (e) { issues = []; }
  }
  if (!issues.length) issues = await search(jira, `${base} ORDER BY statusCategoryChangedDate DESC`, 15);

  const kw = ctx.keywords;
  const changes = issues.map((i) => {
    const text = `${i.fields.summary} ${adfToText(i.fields.description)}`.toLowerCase();
    const overlap = kw.filter((k) => text.includes(k));
    return {
      key: i.key,
      summary: i.fields.summary,
      type: i.fields.issuetype?.name,
      shippedOn: i.fields.statuscategorychangedate || i.fields.resolutiondate,
      components: (i.fields.components || []).map((c) => c.name),
      by: i.fields.assignee?.displayName || null,
      overlapWithIncident: overlap,
      riskHint: overlap.length >= 2 ? 'high' : overlap.length === 1 ? 'medium' : 'low',
    };
  }).sort((a, b) => b.overlapWithIncident.length - a.overlapWithIncident.length);

  return { incident: { key: ctx.key, summary: ctx.summary, created: ctx.created }, windowDays: d, scope, changes };
}

// ---------- write-back ----------
function para(text, strong) {
  const t = { type: 'text', text };
  if (strong) t.marks = [{ type: 'strong' }];
  return t;
}

export function buildBriefAdf({ suspectedCause, relatedKeys, suggestedOwner, nextSteps }) {
  const content = [
    { type: 'heading', attrs: { level: 3 }, content: [para('🔁 Déjà Bug triage brief')] },
    { type: 'paragraph', content: [para('Suspected cause: ', true), para(suspectedCause)] },
  ];
  if (relatedKeys.length) {
    content.push({ type: 'paragraph', content: [para('Seen before in: ', true), para(relatedKeys.join(', '))] });
  }
  if (suggestedOwner) {
    content.push({ type: 'paragraph', content: [para('Suggested owner: ', true), para(suggestedOwner)] });
  }
  const steps = (nextSteps || '').split(/\n|;|(?:\s+\d+\.\s+)/).map((s) => s.replace(/^[-*•\d.\s]+/, '').trim()).filter(Boolean);
  if (steps.length) {
    content.push({ type: 'paragraph', content: [para('Next steps:', true)] });
    content.push({
      type: 'bulletList',
      content: steps.slice(0, 8).map((s) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [para(s)] }] })),
    });
  }
  content.push({ type: 'paragraph', content: [{ type: 'text', text: 'Posted by the Déjà Bug Rovo agent from your team\'s incident history.', marks: [{ type: 'em' }] }] });
  return { type: 'doc', version: 1, content };
}

export function parseKeys(s) {
  return [...new Set(String(s || '').toUpperCase().split(/[\s,;]+/).filter((k) => ISSUE_KEY_RE.test(k)))].slice(0, 5);
}

export async function postTriageBrief(jira, key, { suspectedCause, relatedIssueKeys, suggestedOwner, nextSteps }) {
  if (!suspectedCause || !suspectedCause.trim()) throw new UserError('I need a suspected cause before posting a brief.');
  const relatedKeys = parseKeys(relatedIssueKeys).filter((k) => k !== key);
  const body = buildBriefAdf({ suspectedCause: suspectedCause.trim(), relatedKeys, suggestedOwner, nextSteps });
  await jira('POST', `/rest/api/3/issue/${key}/comment`, { body });

  const done = { comment: true, label: false, linked: [] };
  try {
    await jira('PUT', `/rest/api/3/issue/${key}`, { update: { labels: [{ add: 'deja-bug-triaged' }] } });
    done.label = true;
  } catch (e) { /* label edit not allowed on this issue type — fine */ }
  for (const rk of relatedKeys) {
    try {
      await jira('POST', '/rest/api/3/issueLink', { type: { name: 'Relates' }, inwardIssue: { key }, outwardIssue: { key: rk } });
      done.linked.push(rk);
    } catch (e) { /* missing link type or permission — skip */ }
  }
  return { posted: true, issueKey: key, ...done };
}
