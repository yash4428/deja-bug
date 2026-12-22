# Devpost answers — Déjà Bug (copy field by field)

Hackathon: **Codegeist 2026**. Deadline **23 Dec 2026, 1:30 AM IST**. Submit by 00:30 to be safe.

---

## Project name
Déjà Bug

## Elevator pitch / tagline (short)
Your team has fixed this before. Déjà Bug remembers how: past fixes, recent changes and the right owner, right on the Jira incident.

## Category
**Apps for Software Teams**

## Bonus prizes — tick BOTH
- ✅ **Best Agents (Rovo/Assignable Agents)**: `rovo:agent` "Déjà Bug" with 5 `action` modules and an approval-gated write.
- ✅ **Best App with Atlassian MCP**: `rovo:mcp` module exposing the 5 actions as tools in Rovo, **plus** a standalone MCP server (`mcp/server.mjs`) that works in Claude, Cursor, VS Code or any MCP client. The video covers both tracks from 1:58 (Rovo agent workflow) and shows the MCP server running for real at 2:17.
- **Don't tick:** Teamwork Graph (not used) or Marketplace (not listed).
- (Rules: one submission can win at most one category prize and one bonus prize, but entering both bonus tracks is fine.)

## Built with (tags)
forge, jira, rovo, atlassian, ui-kit, javascript, node.js, jql, mcp, model-context-protocol

## Try it out (links)
1. Installation link (for judges): paste the URL from `INSTALL LINK.txt`
2. GitHub repo: https://github.com/yash4428/deja-bug

## Video
The YouTube link to `Deja Bug FINAL (voiced).mp4` (3:23), uploaded as **Public**. Use `Deja Bug FINAL (captions only).mp4` if you prefer no voice.

---

## About the project (main story — paste as-is)

### Inspiration
Every on-call engineer knows the 2 a.m. feeling: *we've seen this before.* The fix usually exists already, written in a comment on a ticket closed months ago by someone who's asleep. Teams keep paying for the same incident twice because their memory is spread across closed tickets. Codegeist asks for apps that turn context into confident shipping, and a team's incident history is some of the most useful context it has. It's also almost never used while an incident is happening.

### What it does
When an incident is open in Jira, the **Déjà Bug** issue panel answers three questions right on the ticket:
- **Have we seen this before?** Resolved bugs that look like this one, ranked by similarity, each with *how it was fixed*, pulled from the fix or root-cause comment.
- **Who fixed it last time?** The people who resolved the most similar incidents, so you know who to page.
- **What changed recently?** Work completed in the same area in the last 14 days, flagged high, medium or low risk by how much it overlaps with the incident's symptoms.

In our demo, the incident "Checkout returning HTTP 500" with a "timeout acquiring connection from pool" error turns up two things in seconds. The first is a past incident where a deploy shrank the DB pool, along with the rollback that fixed it. The second is a change shipped this week that reduced the pool timeout, flagged **high risk**. That's the likely root cause, found without reading a single old ticket.

The same logic is also packaged for both of Codegeist's AI tracks:
- **Rovo agent** (`rovo:agent` with 5 `action` modules: get context, find similar incidents, recent changes, suggest owner, post triage brief). Say "Triage this incident" and it runs the steps, writes a brief that cites an issue key for every claim, and **only posts it to the issue after you approve**.
- **MCP server**, in two forms: the Forge `rovo:mcp` module puts the 5 tools into any custom Rovo agent, and a standalone stdio MCP server (`mcp/server.mjs`) brings them to Claude, Cursor, VS Code or any other MCP client, against live Jira or built-in demo data. Run `npm run agent-demo` to watch a real MCP client triage the demo incident in about a second.

### How we built it
- A **Forge** app on Node 22: a UI Kit `jira:issuePanel` with a resolver, `rovo:agent`, five `action` modules and `rovo:mcp`.
- A standalone **MCP server** built with the official MCP TypeScript SDK. It registers the same 5 tools (read tools are annotated `readOnlyHint`) and plugs a Jira client into the same core functions: a REST client with an API token for live sites, or an in-memory Jira loaded with our seed history for demo mode.
- It calls Jira REST API v3 (`/search/jql`, issue, comment, issueLink) **as the current user**, so results respect Jira permissions. Issue keys are validated before any call.
- **Matching engine:**
  1. Extract keywords from the summary and description, with stopwords removed.
  2. Search Jira with JQL: a text query, a component query, then per-keyword fallbacks for small sites.
  3. Re-rank by shared terms, shared components and whether a fix was recorded. Only issues of the same type count as incidents.
- **Change risk:** each recent change is scored by how much it overlaps with the incident's symptom keywords.
- No external egress and no paid LLM. The app is eligible for **Runs on Atlassian**.
- The core logic is pure functions. **11 tests** cover it: 8 against a mocked Jira (including our real demo incident) and 3 that drive the MCP server through a real MCP client (tool list, the full agent workflow, and rejecting bad keys before any Jira call).

### Challenges we ran into
- **Rovo access:** Rovo isn't enabled on our free sites, so we couldn't record the agent inside Rovo chat. To show the agent and MCP tools working anyway, we built a standalone MCP server. A real MCP client runs the agent's exact workflow against it in the video.
- **Relevance on small data:** combined text search was too strict, and early versions counted recent tasks as "incidents". We added fallback queries, issue-type filtering and a stopword list tuned on real incident text, which made the pool-timeout change correctly rank as high risk.

### Accomplishments we're proud of
- It finds the right root cause on real Jira data in one click.
- One tested core serves four surfaces: the issue panel, the Rovo agent, Rovo MCP tools, and a standalone MCP server for any AI client.
- It respects user permissions, stores no data and is Runs on Atlassian eligible.

### What we learned
Forge's UI Kit, resolvers, Rovo actions, the new `rovo:mcp` module and the MCP SDK. Designing tools for an agent (small, single-purpose, validated inputs, write actions behind approval) also made the panel code simpler. We also learned how much context already sits in closed Jira tickets.

### What's next
Bitbucket deployments as a "what changed" source, Confluence postmortems as fix sources, Teamwork Graph to find owners across teams, linking Jira Service Management customer tickets to incidents, and a Marketplace listing.

---

## "Explain how your project meets the main technology requirement"
Déjà Bug is built entirely on **Atlassian Forge** and integrates with **Jira**. A UI Kit `jira:issuePanel` and a Forge resolver read issues, comments, components and recently completed work through Jira REST API v3 as the signed-in user. The app also includes **Rovo** modules: a `rovo:agent` with five `action` modules (one of which writes comments, labels and issue links after the user approves) and a `rovo:mcp` server exposing those actions as tools. A standalone MCP server in the repo makes the same tools available to any MCP client against Jira Cloud.

## Note on the Rovo agent / MCP (paste under the explanation)
Rovo isn't available on our free Jira sites, so the video shows the issue panel live in Jira. For the agent and MCP tools, it shows the standalone MCP server with a real MCP client running the agent's exact workflow on our demo data. The Rovo agent, the `rovo:mcp` tools and the standalone server all call the **same tested core functions** the panel uses.
- **Rovo agent:** on a Rovo-enabled site, open Rovo chat, pick **Déjà Bug** and say "Triage this incident", then "yes, post it".
- **MCP in Rovo:** Rovo → Create agent → Tools → add **Deja Bug Incident Memory**.
- **MCP anywhere:** `git clone https://github.com/yash4428/deja-bug && cd deja-bug && npm install && npm run agent-demo`, or add `node mcp/server.mjs --demo` to Claude/Cursor as an MCP server.

## Testing instructions for judges
1. Open the installation link, choose a Jira site and install.
2. To get demo data, create a company-managed or Kanban Jira project, then run `npm run seed` from the repo with `JIRA_SITE`, `JIRA_EMAIL`, `JIRA_TOKEN` and `JIRA_PROJECT` set (see README). It creates 12 resolved incidents with fixes, 4 recent changes and one open incident.
3. Open the open incident, click the app icon under the title and open **Déjà Bug**.
4. **Rovo agent (Rovo-enabled sites):** open Rovo chat → **Déjà Bug** → "Triage this incident" → "yes, post it". The brief is posted as a comment, labelled `deja-bug-triaged`, with links to the related issues.
5. **MCP, no Jira needed:** `git clone https://github.com/yash4428/deja-bug && cd deja-bug && npm install && npm run agent-demo`. To use it from your own MCP client, see "Try the MCP server" in the README.
