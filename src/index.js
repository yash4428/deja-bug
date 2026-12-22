// Rovo action handlers. Each is also exposed as an MCP tool via rovo:mcp.
import { makeJira } from './jira';
import {
  resolveIssueKey, UserError,
  getIncidentContext, findSimilarIncidents, suggestOwner, recentChanges, postTriageBrief,
} from './core';

function wrap(fn) {
  return async (payload, context) => {
    try {
      const key = resolveIssueKey(payload);
      return await fn(makeJira('user'), key, payload, context);
    } catch (e) {
      if (e instanceof UserError) return { error: e.message };
      console.error(e);
      return { error: `Déjà Bug could not finish this step: ${e.message}` };
    }
  };
}

export const getContext = wrap((jira, key) => getIncidentContext(jira, key));

export const findSimilar = wrap((jira, key) => findSimilarIncidents(jira, key, 5));

export const getOwner = wrap((jira, key) => suggestOwner(jira, key));

export const getRecentChanges = wrap((jira, key, payload) => recentChanges(jira, key, payload.days || 14));

export const postBrief = wrap((jira, key, payload) =>
  postTriageBrief(jira, key, {
    suspectedCause: payload.suspectedCause,
    relatedIssueKeys: payload.relatedIssueKeys,
    suggestedOwner: payload.suggestedOwner,
    nextSteps: payload.nextSteps,
  })
);
