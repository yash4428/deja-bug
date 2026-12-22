import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../mcp/server.mjs';
import { makeDemoJira } from '../mcp/jira-clients.mjs';

async function connect() {
  const jira = makeDemoJira();
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(jira).connect(a);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
  return { client, jira };
}

test('MCP server lists the same five tools as the rovo:mcp module', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(),
    ['find-similar-incidents', 'get-incident-context', 'get-recent-changes', 'post-triage-brief', 'suggest-incident-owner']);
  assert.equal(tools.find((t) => t.name === 'find-similar-incidents').annotations.readOnlyHint, true);
});

test('MCP agent workflow on the demo incident finds KAN-1 and flags KAN-13', async () => {
  const { client, jira } = await connect();
  const call = async (name, args) => (await client.callTool({ name, arguments: { issueKey: 'KAN-17', ...args } })).structuredContent;
  assert.equal((await call('find-similar-incidents')).similar[0].key, 'KAN-1');
  const ch = await call('get-recent-changes', { days: 14 });
  assert.equal(ch.changes[0].key, 'KAN-13');
  assert.equal(ch.changes[0].riskHint, 'high');
  assert.equal((await call('suggest-incident-owner')).candidates[0].name, 'Aarav Mehta');
  const posted = await call('post-triage-brief', { suspectedCause: 'KAN-13 shrank the pool.', relatedIssueKeys: 'KAN-1, KAN-13' });
  assert.equal(posted.posted, true);
  assert.ok(jira.writes.some((w) => w.path.endsWith('/comment')));
});

test('MCP tools reject bad issue keys without calling Jira', async () => {
  const { client, jira } = await connect();
  const r = await client.callTool({ name: 'get-incident-context', arguments: { issueKey: 'DROP TABLE' } });
  assert.equal(r.isError, true);
  assert.equal(jira.writes.length, 0);
});
