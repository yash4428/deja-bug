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

const PAST = [
  ['Checkout returns HTTP 500 after payment-service deploy', ['payments', 'checkout'],
    'Checkout failing for ~20% of orders after payment-service v2.3.1 rolled out. Logs: "timeout acquiring connection from pool" in PaymentService.',
    'Root cause: v2.3.1 lowered the DB connection pool max from 50 to 10, so the pool was exhausted under peak load. Fix: rolled back to v2.3.0, then raised pool max to 60 and added a pool-saturation alert.'],
  ['Payment service "connection refused" after database failover', ['payments'],
    'After the primary Postgres failover, payment-service kept pointing at the old node. Checkout errors spiked to 30%.',
    'Root cause: payment-service used the node hostname instead of the cluster endpoint. Fix: switched the connection string to the cluster endpoint and enabled connection validation on borrow.'],
  ['Checkout fails during flash sale with 500 errors from payment gateway', ['payments', 'checkout'],
    'During the Diwali flash sale, payment gateway calls returned 429 and checkout surfaced 500s to users.',
    'Root cause: gateway rate limit hit; our client retried with no backoff. Fix: exponential backoff with jitter, raised gateway quota, and return a friendly retry message instead of a 500.'],
  ['Checkout latency spike, p99 above 8 seconds', ['checkout'],
    'p99 checkout latency jumped from 900ms to 8s. Traces show calls to currency-service hanging.',
    'Root cause: missing gRPC deadline on currency-service calls. Fix: added 2s deadline and one retry; dashboards now track currency-service latency.'],
  ['Valid cards declined at payment step', ['payments'],
    'Users report valid cards declined. No gateway errors, payment-service returns failure immediately.',
    'Root cause: the paymentFailure feature flag was left on at 10% after a chaos test. Fix: turned the flag off and added a flag audit check to the release checklist.'],
  ['Cart items disappear intermittently', ['cart'],
    'Some users lose cart items between page loads.',
    'Root cause: Redis eviction policy was allkeys-lru and cart keys were evicted under memory pressure. Fix: moved to volatile-lru, gave cart keys no TTL, and raised Redis memory.'],
  ['Recommendation service crashes with OOMKilled', ['recommendations'],
    'recommendation-service pods restart every ~40 minutes with OOMKilled.',
    'Root cause: unbounded in-memory product cache. Fix: capped cache at 5k items and raised memory limit to 512Mi.'],
  ['Order confirmation emails delayed by hours', ['email'],
    'Customers receive confirmation emails 2-3 hours late.',
    'Root cause: Kafka consumer lag on the orders topic after traffic doubled. Fix: scaled email consumers from 2 to 6 and added a consumer-lag alert.'],
  ['Product images return 404 after CDN change', ['frontend'],
    'All product images 404 after moving to the new CDN bucket.',
    'Fix: corrected the image path prefix in the CDN origin config and purged the cache.'],
  ['Shipping quote shows wrong currency', ['shipping'],
    'Shipping cost shows USD even when the user selected INR.',
    'Root cause: shipping-service ignored the currency header. Fix: pass currency through and convert with currency-service.'],
  ['Users stuck in login redirect loop on Safari', ['frontend'],
    'Safari users loop between /login and /home.',
    'Root cause: session cookie missing SameSite=None; Secure. Fix: set cookie attributes and added a Safari e2e test.'],
  ['Ad service high CPU after traffic increase', ['ads'],
    'ad-service CPU pinned at 100% during evening peak.',
    'Fix: tuned GC settings and cached ad selection per category for 60s.'],
];

const RECENT_CHANGES = [
  ['Reduce payment-service DB connection pool idle timeout', ['payments'], 'Lower idle timeout from 10m to 30s and max pool size to 12 to cut DB costs.'],
  ['Upgrade payment-service Postgres driver to v5', ['payments'], 'Driver upgrade for security patch. Connection pool defaults changed in v5.'],
  ['Add INR as a supported currency', ['checkout'], 'Adds INR to currency selector and checkout.'],
  ['New hero banner on home page', ['frontend'], 'Marketing banner for the winter sale.'],
];

const OPEN = ['Checkout returning HTTP 500 for ~12% of orders since this morning', ['payments', 'checkout'],
  'Since about 09:40 IST, ~12% of checkout attempts fail with HTTP 500. Error in payment-service logs: "PaymentService: timeout acquiring connection from pool after 3000ms". Started shortly after this morning\'s payment-service release. Cart and browse look healthy.'];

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
