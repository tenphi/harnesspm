# Scripts as commands or as MCP tools

Should harnesspm serve package scripts as tools of an MCP server of its own, instead of the `harnesspm run` command? Checked in December 2026. The decision is in [spec 13.16](../spec/13-open-questions.md#1316-harnesspm-as-an-mcp-server-rejected).

**In short**

- For coding agents, the common advice in 2026 is a command plus a skill. MCP fits agents without a shell, remote services with per-user sign-in, and central policy.
- Loading MCP tool definitions on demand narrowed the token gap, but did not close it in every test. Fit decides more than tokens.
- MCP can now serve skills (SEP-2640). Claude Code supports that only in some local sessions, not in cloud sessions or `claude -p`.

## What others chose

| Who | What | Source |
| --- | --- | --- |
| Playwright (Microsoft) | Ships a CLI with skills next to its MCP server. The MCP README: "If you are using a **coding agent**, you might benefit from using the CLI+SKILLS instead", because "CLI invocations are more token-efficient: they avoid loading large tool schemas and verbose accessibility trees into the model context". | [playwright-mcp README](https://github.com/microsoft/playwright-mcp/blob/main/README.md), [Playwright CLI](https://playwright.dev/agent-cli/introduction) |
| GitHub Agentic Workflows | Made its built-in Playwright tool CLI-only in September 2026. Reasons: no tool schemas in the context on every turn, one npm package instead of a container to pin and update, one command to allow, and direct access to local servers. MCP stays available for workflows that need state across many turns. | [Why the built-in Playwright tool is now CLI-only](https://github.github.com/gh-aw/blog/2026-09-01-why-playwright-cli-replaces-playwright-mcp/) |
| OpenRouter | One GitHub task on Claude Sonnet 5.5: the `gh` CLI used 1,421 input tokens, `gh` with a skill 3,315, the GitHub MCP server with its 46 default tools 59,417, and the same 46 tools behind tool search 30,334. Their advice: "Your own CLI, or one the model uses inconsistently" → the CLI plus a skill; "No CLI, no shell, or you need the server's auth and permissions" → MCP, scoped to the tools needed. | [MCP vs CLI vs Skills](https://openrouter.ai/blog/insights/mcp-vs-cli-vs-skills/) |
| Checkly | The same browser task, three runs each in Claude Code: Playwright's MCP server used about 48K to 50K tokens, its CLI with a skill about 45K to 48K. Claude Code now loads MCP tool definitions on demand, and the server writes page snapshots to files, so the two cost about the same. | [CLIs are more token-efficient than MCP. Or are they?](https://www.checklyhq.com/blog/mcp-vs-cli-token-efficiency/) |

So the token cost depends on the tool and the agent. Where a tool's output dominates, as in a browser, the two cost about the same. Where tool definitions dominate, a command stays cheaper.

## What the agents do

The agent facts behind the decision live in [agent-capabilities.md](agent-capabilities.md):

- Claude Code cloud sessions approve built-in tools by themselves, but MCP tool calls still ask ([Cloud sessions](agent-capabilities.md#cloud-sessions)).
- A user-scope MCP server that a setup script added did not load in the first cloud session of a new environment ([Cloud sessions](agent-capabilities.md#cloud-sessions)).
- Claude Code's Bash sandbox covers commands that the model runs. Command hooks and local MCP servers run outside it ([Settings, hooks, permissions](agent-capabilities.md#settings-hooks-permissions)).
- Claude Code loads MCP tool definitions on demand, and refreshes a connected server's tool list when the server says it changed ([Skills, sub-agents, MCP, memory](agent-capabilities.md#skills-sub-agents-mcp-memory)).
- Skills from MCP servers are a beta in Claude Code, not supported in cloud sessions or `claude -p`, and cannot use `allowed-tools` or `` !`command` `` ([Skills, sub-agents, MCP, memory](agent-capabilities.md#skills-sub-agents-mcp-memory)).
- Codex starts stdio MCP servers from an almost empty environment ([Skills, plugins, memory](agent-capabilities.md#skills-plugins-memory)).

## The Skills extension

[SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension) serves Agent Skills as MCP resources under `skill://` URIs, with `skills/list` and `skills/get`. It reached Final status in the extensions track in 2026. It treats a skill served over MCP as riskier than a tool call:

- "Hosts MUST NOT allow MCP-served skill content to cause host-side code execution without explicit per-skill user approval."
- A copy that a host caches on disk keeps that status: "Cached bytes do not graduate to filesystem-skill trust by residing locally."

It suits skills that depend on the user's account with a service. A package's skills are the same for everyone who installs a version, and harnesspm already decides their trust through the lock and `trust` ([spec 6](../spec/06-trust.md)).
