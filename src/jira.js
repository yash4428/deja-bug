import api, { route, assumeTrustedRoute } from '@forge/api';

// Calls Jira as the current user, so the agent only sees what that user can see.
// Paths are built only inside core.js from validated issue keys, never from raw model text.
export function makeJira(as = 'user') {
  const client = as === 'app' ? api.asApp() : api.asUser();
  return async function jira(method, path, body) {
    const res = await client.requestJira(assumeTrustedRoute(path), {
      method,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return null;
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Jira ${method} ${path.split('?')[0]} failed (${res.status}): ${text.slice(0, 300)}`);
    }
    return text ? JSON.parse(text) : null;
  };
}

export { route };
