#!/usr/bin/env node
// Déjà Bug MCP server (stdio).
// Exposes the same five tools as the Forge `rovo:mcp` module, so any MCP client
// (Claude, Cursor, VS Code, a custom agent) can triage Jira incidents with your team's history.
//
//   Live Jira:  JIRA_SITE=you.atlassian.net JIRA_EMAIL=you@x.com JIRA_TOKEN=<api token> node mcp/server.mjs
//   Demo data:  node mcp/server.mjs --demo        (in-memory Jira, open incident KAN-17)
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  resolveIssueKey, UserError,
  getIncidentContext, findSimilarIncidents, recentChanges, suggestOwner, postTriageBrief,
} from '../src/core.js';
import { makeRestJira, makeDemoJira } from './jira-clients.mjs';

export function createServer(jira) {
  const server = new McpServer({ name: 'deja-bug', version: '1.1.0' });
  const issueKey = z.string().describe('Jira issue key of the incident, e.g. KAN-17');

  const tool = (name, config, fn) =>
    server.registerTool(name, config, async (args) => {
      try {
        const key = resolveIssueKey(args);
        const result = await fn(key, args);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], structuredContent: result };
      } catch (e) {
        const msg = e instanceof UserError ? e.message : `Déjà Bug could not finish this step: ${e.message}`;
        return { content: [{ type: 'text', text: msg }], isError: true };
      }
    });

  const read = { readOnlyHint: true, openWorldHint: false };

  tool('get-incident-context', {
    title: 'Get incident context',
    description: 'Reads a Jira incident or bug: summary, description, status, components, links, recent comments and the keywords Déjà Bug uses for matching.',
    inputSchema: { issueKey }, annotations: read,
  }, (key) => getIncidentContext(jira, key));

  tool('find-similar-incidents', {
    title: 'Find similar past incidents',
    description: 'Finds resolved Jira issues that look like the given incident, ranked by similarity, with how each was fixed and who fixed it.',
    inputSchema: { issueKey }, annotations: read,
  }, (key) => findSimilarIncidents(jira, key, 5));

  tool('get-recent-changes', {
    title: 'Get recent changes in this area',
    description: 'Lists work completed recently in the same project and components as the incident, flagged high/medium/low risk by overlap with the incident symptoms.',
    inputSchema: { issueKey, days: z.number().int().min(1).max(90).optional().describe('Days to look back (default 14)') },
    annotations: read,
  }, (key, a) => recentChanges(jira, key, a.days || 14));

  tool('suggest-incident-owner', {
    title: 'Suggest incident owner',
    description: 'Suggests who should own the incident, based on who fixed the most similar past incidents.',
    inputSchema: { issueKey }, annotations: read,
  }, (key) => suggestOwner(jira, key));

  tool('post-triage-brief', {
    title: 'Post triage brief',
    description: 'Posts a triage brief comment on the incident, adds the deja-bug-triaged label and links related issues. Only call after the user confirms.',
    inputSchema: {
      issueKey,
      suspectedCause: z.string().describe('One or two sentences on the most likely cause, citing issue keys'),
      relatedIssueKeys: z.string().optional().describe('Comma-separated related issue keys (max 5)'),
      suggestedOwner: z.string().optional().describe('Suggested owner and why'),
      nextSteps: z.string().optional().describe('Next steps separated by semicolons'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (key, a) => postTriageBrief(jira, key, a));

  return server;
}

export function jiraFromEnv(argv = process.argv, env = process.env) {
  if (argv.includes('--demo') || env.DEJA_BUG_DEMO === '1') return { jira: makeDemoJira(), mode: 'demo' };
  const { JIRA_SITE, JIRA_EMAIL, JIRA_TOKEN } = env;
  if (!JIRA_SITE || !JIRA_EMAIL || !JIRA_TOKEN) {
    throw new Error('Set JIRA_SITE, JIRA_EMAIL and JIRA_TOKEN, or run with --demo for the built-in demo incident history.');
  }
  return { jira: makeRestJira({ site: JIRA_SITE, email: JIRA_EMAIL, token: JIRA_TOKEN }), mode: 'live' };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { jira, mode } = jiraFromEnv();
    await createServer(jira).connect(new StdioServerTransport());
    console.error(`Déjà Bug MCP server running on stdio (${mode} mode)`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
