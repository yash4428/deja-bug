// Resolver for the Jira issue panel (UI Kit).
import Resolver from '@forge/resolver';
import { makeJira } from './jira';
import { findSimilarIncidents, recentChanges, rankOwners } from './core';

const resolver = new Resolver();

resolver.define('getInsights', async ({ context }) => {
  const key = context?.extension?.issue?.key;
  if (!key) return { error: 'Open this panel on a Jira issue.' };
  try {
    const jira = makeJira('user');
    const [sim, changes] = await Promise.all([
      findSimilarIncidents(jira, key, 5),
      recentChanges(jira, key, 14),
    ]);
    return {
      key,
      similar: sim.similar,
      keywords: sim.incident.keywordsUsed,
      owners: rankOwners(sim.similar).slice(0, 3),
      changes: changes.changes.slice(0, 5),
      windowDays: changes.windowDays,
    };
  } catch (e) {
    console.error(e);
    return { error: e.message };
  }
});

export const handler = resolver.getDefinitions();
