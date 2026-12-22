import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractKeywords, adfToText, findSimilarIncidents, recentChanges, suggestOwner,
  postTriageBrief, resolveIssueKey, parseKeys, UserError,
} from '../src/core.js';

const doc = (t) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const mk = (key, summary, comps, desc, opts = {}) => ({
  key,
  fields: {
    summary, description: doc(desc), components: comps.map((name) => ({ name })),
    issuetype: { name: opts.type || 'Bug' }, status: { name: opts.status || 'Done' },
    assignee: opts.who ? { displayName: opts.who, accountId: 'id-' + opts.who } : null,
    statuscategorychangedate: '2026-12-15T10:00:00.000+0000',
    comment: { comments: (opts.comments || []).map((t) => ({ author: { displayName: opts.who || 'Bot' }, created: 'x', body: doc(t) })) },
    issuelinks: [], labels: [],
  },
});

const DB = {
  'SHOP-20': mk('SHOP-20', 'Checkout returning HTTP 500 for ~12% of orders since this morning', ['payments', 'checkout'],
    'Error in payment-service logs: "PaymentService: timeout acquiring connection from pool after 3000ms".', { status: 'To Do' }),
  'SHOP-1': mk('SHOP-1', 'Checkout returns HTTP 500 after payment-service deploy', ['payments', 'checkout'],
    'Logs: timeout acquiring connection from pool in PaymentService.', { who: 'Aarav', comments: ['Root cause: pool max lowered. Fix: rolled back and raised pool max.'] }),
  'SHOP-2': mk('SHOP-2', 'Payment service connection refused after database failover', ['payments'],
    'payment-service kept pointing at old node.', { who: 'Meera', comments: ['Fix: cluster endpoint.'] }),
  'SHOP-6': mk('SHOP-6', 'Cart items disappear intermittently', ['cart'], 'Redis eviction.', { who: 'Meera', comments: ['Fix: volatile-lru'] }),
  'SHOP-13': mk('SHOP-13', 'Reduce payment-service DB connection pool idle timeout', ['payments'],
    'Lower idle timeout and max pool size.', { type: 'Task', who: 'Kabir' }),
  'SHOP-15': mk('SHOP-15', 'New hero banner on home page', ['frontend'], 'Marketing banner.', { type: 'Task', who: 'Kabir' }),
};

const calls = [];
async function fakeJira(method, path, body) {
  calls.push({ method, path, body });
  if (method === 'GET' && path.startsWith('/rest/api/3/issue/')) {
    const key = path.split('/')[5].split('?')[0];
    return DB[key];
  }
  if (method === 'POST' && path === '/rest/api/3/search/jql') {
    const { jql } = body;
    const exclude = /issuekey != (\S+)/.exec(jql)[1];
    let res = Object.values(DB).filter((i) => i.key !== exclude && i.fields.status.name === 'Done');
    if (jql.includes('issuetype not in (Bug)')) res = res.filter((i) => i.fields.issuetype.name !== 'Bug');
    if (jql.includes('issuetype = "Bug"')) res = res.filter((i) => i.fields.issuetype.name === 'Bug');
    const comp = /component in \(([^)]+)\)/.exec(jql);
    if (comp) {
      const names = comp[1].split(',').map((s) => s.trim().replace(/"/g, ''));
      res = res.filter((i) => i.fields.components.some((c) => names.includes(c.name)));
    }
    const txt = /text ~ "([^"]+)"/.exec(jql);
    if (txt) {
      const words = txt[1].toLowerCase().split(' ');
      res = res.filter((i) => words.some((w) => JSON.stringify(i.fields).toLowerCase().includes(w)));
    }
    return { issues: res };
  }
  return {};
}

test('keywords skip stopwords', () => {
  const kw = extractKeywords('Checkout returning HTTP 500 for ~12% of orders since this morning timeout acquiring connection from pool');
  assert.ok(kw.includes('checkout'));
  assert.ok(kw.includes('pool'));
  assert.ok(!kw.includes('since') && !kw.includes('morning'));
});

test('adf flattening', () => {
  assert.equal(adfToText(doc('hello')).trim(), 'hello');
});

test('issue key validation', () => {
  assert.equal(resolveIssueKey({ context: { jira: { issueKey: 'shop-20' } } }), 'SHOP-20');
  assert.throws(() => resolveIssueKey({ issueKey: 'DROP TABLE' }), UserError);
  assert.throws(() => resolveIssueKey({}), UserError);
  assert.deepEqual(parseKeys('SHOP-1, shop-2; nonsense SHOP-1'), ['SHOP-1', 'SHOP-2']);
});

test('finds the pool-exhaustion incident first, with its fix', async () => {
  const r = await findSimilarIncidents(fakeJira, 'SHOP-20');
  console.log(JSON.stringify(r, null, 2));
  assert.equal(r.similar[0].key, 'SHOP-1');
  assert.match(r.similar[0].howItWasFixed.text, /rolled back/);
  assert.ok(!r.similar.find((s) => s.key === 'SHOP-6'), 'unrelated cart bug should not rank');
});

test('recent changes flag the pool change as high risk', async () => {
  const r = await recentChanges(fakeJira, 'SHOP-20', 14);
  console.log(JSON.stringify(r, null, 2));
  assert.equal(r.changes[0].key, 'SHOP-13');
  assert.equal(r.changes[0].riskHint, 'high');
});

test('owner suggestion', async () => {
  const r = await suggestOwner(fakeJira, 'SHOP-20');
  console.log(JSON.stringify(r.candidates, null, 2));
  assert.equal(r.candidates[0].name, 'Aarav');
});

test('post brief writes comment, label, links', async () => {
  calls.length = 0;
  const r = await postTriageBrief(fakeJira, 'SHOP-20', {
    suspectedCause: 'Pool exhaustion after SHOP-13 lowered max pool size.',
    relatedIssueKeys: 'SHOP-1, SHOP-13, SHOP-20', suggestedOwner: 'Aarav', nextSteps: 'Roll back; raise pool max; add alert',
  });
  assert.equal(r.posted, true);
  assert.deepEqual(r.linked, ['SHOP-1', 'SHOP-13']);
  const comment = calls.find((c) => c.path.endsWith('/comment'));
  assert.equal(comment.body.body.content.find((n) => n.type === 'bulletList').content.length, 3);
  await assert.rejects(() => postTriageBrief(fakeJira, 'SHOP-20', { suspectedCause: ' ' }), UserError);
});

test('real seed incident: pool change is high risk', async () => {
  DB['SHOP-20'].fields.summary = 'Checkout returning HTTP 500 for ~12% of orders since this morning';
  DB['SHOP-20'].fields.description = { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: `Since about 09:40 IST, ~12% of checkout attempts fail with HTTP 500. Error in payment-service logs: "PaymentService: timeout acquiring connection from pool after 3000ms". Started shortly after this morning's payment-service release. Cart and browse look healthy.` }] }] };
  const r = await recentChanges(fakeJira, 'SHOP-20', 14);
  assert.equal(r.changes[0].key, 'SHOP-13');
  assert.equal(r.changes[0].riskHint, 'high');
  const s = await findSimilarIncidents(fakeJira, 'SHOP-20');
  assert.equal(s.similar[0].key, 'SHOP-1');
});
