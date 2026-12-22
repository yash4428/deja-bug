# Déjà Bug — incident memory for Jira

**Your team has fixed this before. Déjà Bug remembers how.**

When a new incident lands in Jira, the on-call engineer usually starts from zero, even though the team has often fixed the same failure before. That fix is buried in a closed ticket's comments, and the person who knows it isn't on call. Déjà Bug is a Forge app with a **Rovo agent** and an **MCP server** (both inside Rovo via `rovo:mcp`, and as a standalone MCP server any AI client can use). It reads your Jira history and, in seconds, tells you:

- **Seen before?** These are resolved incidents that look like this one, ranked by similarity, each with *how it was fixed* and *who fixed it*.
- **What changed?** This is work shipped recently in the same components, flagged by how much it overlaps with the incident.
- **Who should own it?** The suggestion is the people who fixed the most similar incidents.
- **Triage brief:** after you confirm, the agent posts a structured comment, labels the issue `deja-bug-triaged` and links the related tickets.

## What's in the app

| Forge module | What it does |
|---|---|
| `rovo:agent` **Déjà Bug** | Triage workflow agent in Rovo chat. It never writes to Jira without confirmation. |
| `action` ×5 | `get-incident-context`, `find-similar-incidents`, `get-recent-changes`, `suggest-incident-owner`, `post-triage-brief` |
| `rovo:mcp` **Deja Bug Incident Memory** | Exposes the same 5 actions as MCP tools, so any custom agent in Rovo Studio or a third-party AI client can use them |
| `jira:issuePanel` (UI Kit) | Shows similar incidents, past owners and risky recent changes right on the issue |
| `mcp/server.mjs` (standalone) | The same 5 tools as a stdio MCP server for Claude, Cursor, VS Code or any MCP client, against live Jira (API token) or built-in demo data |

## Codegeist bonus tracks

**Best Rovo Agent.** `rovo:agent` *Déjà Bug* runs a fixed triage workflow: context → similar incidents → recent changes → owner → cited brief → **asks for approval** → posts. It cites issue keys for every claim, says when evidence is weak, and never writes to Jira without a yes.

**Best MCP App.** The five actions are exposed twice: inside Rovo through the Forge `rovo:mcp` module (*Deja Bug Incident Memory*), and outside Atlassian through `mcp/server.mjs`. Both call the same tested functions in `src/core.js`. Read tools carry `readOnlyHint`, issue keys are validated before any call, and the write tool only adds a comment, a label and links.

### Try the MCP server in 30 seconds (no Jira needed)

```bash
npm install
npm run agent-demo          # a real MCP client runs the agent workflow against demo data (KAN-17)
```

Add it to any MCP client (Claude Desktop / Claude Code / Cursor `mcpServers` config):

```json
{
  "mcpServers": {
    "deja-bug": {
      "command": "node",
      "args": ["/path/to/deja-bug/mcp/server.mjs", "--demo"]
    }
  }
}
```

For live Jira, drop `--demo` and add `"env": { "JIRA_SITE": "you.atlassian.net", "JIRA_EMAIL": "you@x.com", "JIRA_TOKEN": "<api token>" }`. The server then acts as that user, so it only sees what they can see.

All Jira calls run **as the current user** (`asUser`), so the agent only sees issues that user can see. Issue keys are validated before any API call. The app has no external egress and doesn't call any paid LLM, because Rovo does the reasoning.

## Run it (about 20 minutes)

```bash
# 0. One-time setup (Node 22+)
npm install -g @forge/cli
forge login                      # uses an API token from id.atlassian.com/manage/api-tokens

# 1. Give this folder its own app id (writes it into manifest.yml)
cd deja-bug
forge register                   # only if you fork it: gives it your own app id
npm install
forge lint

# 2. Deploy + install on your developer site
forge deploy
forge install --product jira --site <yoursite>.atlassian.net
```

You need a free developer site from <https://go.atlassian.com/cloud-dev>, with Rovo available. The **Ask Rovo** button should show at the top of Jira.

### Seed demo data

1. In Jira, create a **company-managed** Scrum or Kanban software project with key `SHOP`. Company-managed projects support components, which improves matching.
2. Optional: invite one or two teammates so "who fixed it" shows real names, and copy their account IDs from their profile URL.
3. Run:

```bash
export JIRA_SITE=<yoursite>.atlassian.net JIRA_EMAIL=<you@email> JIRA_TOKEN=<api token> JIRA_PROJECT=SHOP
export JIRA_ASSIGNEES=<accountId1>,<accountId2>   # optional
npm run seed
```

The script creates 12 resolved past incidents with fix notes, 4 recently shipped changes and one open incident: *"Checkout returning HTTP 500 for ~12% of orders since this morning"*. It prints the open incident's link.

### Try it

- Open the open incident. The **Déjà Bug** panel shows SHOP-1 (pool exhaustion) as the top match and *"Reduce payment-service DB connection pool idle timeout"* as a high-risk recent change.
- Open **Ask Rovo**, pick **Déjà Bug**, and say **"Triage this incident"**, then **"yes, post it"**.
- MCP: in Rovo, go to **Create agent → Tools → Add tools**, add *Deja Bug Incident Memory*, and use it from your own agent.

### Share with judges

```bash
forge deploy -e production
forge install --product jira --site <yoursite>.atlassian.net -e production
```

Then go to developer.atlassian.com/console/myapps, open **Deja Bug → Distribution**, turn on sharing and copy the **installation link** for Devpost.

## Tests

```bash
npm test     # 11 tests: matching, ranking, owner and brief logic against a mocked Jira, plus the MCP server end to end
```
