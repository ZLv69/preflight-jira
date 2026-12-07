# Preflight: release readiness for Jira

Preflight answers one question before every release: **can we ship it?**

It checks every work item in a Jira version (fix version) and gives a verdict, **GO**, **AT RISK** or **NO-GO**, with the work items behind it: open blockers, blocked work, stalled or unassigned items, empty descriptions and a tight schedule. It can also draft release notes from finished work.

Built with Atlassian Forge for Codegeist 2026.

## Three ways to use it

1. **Preflight project page.** A "Preflight" tab in each Jira project. Pick a release to see the verdict, progress and a table of work items for every finding. "Ask Preflight what to fix first" opens Rovo Chat with the question ready.
2. **Preflight Rovo agent.** Ask in Rovo Chat: "Is the next release ready to ship?", "What is blocking 2.0?", "Draft release notes for 2.0".
3. **MCP tools and a skill.** The same checks are exposed through the Atlassian MCP server (`rovo:mcp`), so Claude Code, Cursor and other MCP clients can use them. The skill in [`skills/release-readiness/SKILL.md`](skills/release-readiness/SKILL.md) teaches any agent how to use them; Rovo agents can add it as a `rovo:skill`.

## How the verdict is decided

- **NO-GO**: an open work item has Highest, Blocker or Critical priority, or the release date has passed with work still open.
- **AT RISK**: open work; items blocked by unfinished work; in-progress items not updated for 7 days; open items with no assignee; or more than 20% of the work open within 3 days of the release date. A release with no work items is also AT RISK.
- **GO**: every work item is done and none of the above applies.

The rules are plain functions in [`src/readiness.js`](src/readiness.js), covered by unit tests.

## Try it

1. Install the app on your Jira site with the installation link from the Codegeist submission.
2. Open any Jira project and select the **Preflight** tab (it can be under **More**).
3. If the project has no versions, select **Create a sample release**. Preflight creates the version "Checkout 1.0 (sample)", due in 3 days, with 9 work items, and shows a NO-GO verdict. Delete them on the project's Releases page when you are done.
4. In Rovo Chat, choose **Browse agents**, open **Preflight**, and ask "Is Checkout 1.0 (sample) ready to ship?".

### Connect an MCP client (preview)

1. A site admin enables the app's tools in Atlassian Administration: **Apps → Sites → your site → Connected apps → Preflight**.
2. In Claude Code:
   ```bash
   claude mcp add --transport http preflight https://mcp.atlassian.com/forge/b37a47f0-7302-4b3e-8e1e-0b20db5a3b95
   ```
   Then run `/mcp` to sign in. Name the project key in your questions; outside Jira the tools cannot see which project you mean.

## Permissions

- `read:jira-work`: read versions and work items, as the current user.
- `write:jira-work` and `manage:jira-project`: used only by "Create a sample release".

Preflight stores nothing and sends nothing outside your Atlassian site. See [PRIVACY.md](PRIVACY.md).

## Develop

Requires Node.js 22.23.4 or later and the Forge CLI.

```bash
npm install
npm test            # unit tests, no Jira needed
forge deploy
forge install
```

Code map:

- `manifest.yml`: the agent, actions, MCP server, skill and project page.
- `src/readiness.js`: verdict rules (pure functions).
- `src/service.js`: lookups shared by the agent, the MCP tools and the page.
- `src/jira.js`: Jira REST calls, made as the current user.
- `src/index.js`: action handlers.
- `src/resolver.js` and `src/frontend/index.jsx`: the project page (UI Kit).
- `src/sample.js`: the sample release.

## License

MIT. See [LICENSE](LICENSE).
