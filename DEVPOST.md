# Devpost answers — Déjà Bug (copy field by field)

Hackathon: **Codegeist 2026**. Deadline **23 Dec 2026, 1:30 AM IST**. Submit by 00:30 to be safe.

---

## Project name
Déjà Bug

## Elevator pitch / tagline (short)
Your team has fixed this before. Déjà Bug remembers how: past fixes, recent changes and the right owner, right on the Jira incident.

## Category
**Apps for Software Teams**

## Bonus prizes
- **Optional:** Best Agents (Rovo/Assignable agents) and Best app with Atlassian MCP. The app *does* include `rovo:agent`, 5 `action` modules and `rovo:mcp`, but we couldn't demo them because Rovo isn't enabled on our free sites. Tick them only if you're happy with that gamble; the "Note on the Rovo agent" section below explains it honestly.
- **Don't tick:** Teamwork Graph (not used) or Marketplace (not listed).

## Built with (tags)
forge, jira, rovo, atlassian, ui-kit, javascript, node.js, jql, mcp

## Try it out (links)
1. Installation link (for judges): see `INSTALL LINK.txt` in this zip
2. GitHub repo: add after pushing (see HANDOFF.md)

## Video
The YouTube link to `Deja Bug demo.mp4`, uploaded as **Public**.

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

The same logic is also packaged as a **Rovo agent** (`rovo:agent` with 5 `action` modules: get context, find similar incidents, recent changes, suggest owner, post triage brief) and as an **MCP server** (`rovo:mcp` exposing those 5 actions as tools). The agent only posts a brief to the issue after the user approves.

### How we built it
- A **Forge** app on Node 22: a UI Kit `jira:issuePanel` with a resolver, `rovo:agent`, five `action` modules and `rovo:mcp`.
- It calls Jira REST API v3 (`/search/jql`, issue, comment, issueLink) **as the current user**, so results respect Jira permissions. Issue keys are validated before any call.
- **Matching engine:**
  1. Extract keywords from the summary and description, with stopwords removed.
  2. Search Jira with JQL: a text query, a component query, then per-keyword fallbacks for small sites.
  3. Re-rank by shared terms, shared components and whether a fix was recorded. Only issues of the same type count as incidents.
- **Change risk:** each recent change is scored by how much it overlaps with the incident's symptom keywords.
- No external egress and no paid LLM. The app is eligible for **Runs on Atlassian**.
- The core logic is pure functions with 8 unit tests against a mocked Jira, including our real demo incident.

### Challenges we ran into
- **Rovo access:** we built the agent and MCP modules but couldn't enable Rovo on free plans to record them.
- **Relevance on small data:** combined text search was too strict, and early versions counted recent tasks as "incidents". We added fallback queries, issue-type filtering and a stopword list tuned on real incident text, which made the pool-timeout change correctly rank as high risk.

### Accomplishments we're proud of
- It finds the right root cause on real Jira data in one click.
- One codebase serves three surfaces: issue panel, Rovo agent and MCP tools.
- It respects user permissions, stores no data and is Runs on Atlassian eligible.

### What we learned
Forge's UI Kit, resolvers, Rovo actions and the new `rovo:mcp` module. We also learned how much context already sits in closed Jira tickets.

### What's next
Bitbucket deployments as a "what changed" source, Confluence postmortems as fix sources, Teamwork Graph to find owners across teams, linking Jira Service Management customer tickets to incidents, and a Marketplace listing.

---

## "Explain how your project meets the main technology requirement"
Déjà Bug is built entirely on **Atlassian Forge** and integrates with **Jira**. A UI Kit `jira:issuePanel` and a Forge resolver read issues, comments, components and recently completed work through Jira REST API v3 as the signed-in user. The app also includes **Rovo** modules: a `rovo:agent` with five `action` modules (one of which writes comments, labels and issue links after the user approves) and a `rovo:mcp` server exposing those actions as tools.

## Note on the Rovo agent / MCP (add under the explanation if you tick the bonus prizes)
Rovo isn't available on our free Jira sites, so the video shows the issue panel. The agent and MCP tools call the **same tested core functions** the panel uses. On a Rovo-enabled site, open Rovo chat, pick **Déjà Bug** and say "Triage this incident". To use the MCP tools, add **Deja Bug Incident Memory** under Rovo → Create agent → Tools.

## Testing instructions for judges
1. Open the installation link, choose a Jira site and install.
2. To get demo data, create a company-managed or Kanban Jira project, then run `npm run seed` from the repo with `JIRA_SITE`, `JIRA_EMAIL`, `JIRA_TOKEN` and `JIRA_PROJECT` set (see README). It creates 12 resolved incidents with fixes, 4 recent changes and one open incident.
3. Open the open incident, click the app icon under the title and open **Déjà Bug**.
