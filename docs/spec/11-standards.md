# 11. Standards

**In short**

- The package format is **Agent Plugins 1.0**. Skills are **Agent Skills**. The main output is **AGENTS.md**. MCP servers use the Agent Plugins `mcp.json`.
- harnesspm adds only what no standard covers yet: `extends`, trust, rules, hooks, scripts, overrides and added harnesses.
- harnesspm should propose its additions upstream once they are proven.

## 11.1 Standards harnesspm uses

| Standard | Steward | Status (Nov 2026) | How harnesspm uses it |
| --- | --- | --- | --- |
| [Agent Plugins](https://agent-plugins.org/) | Vendor-neutral steering committee (Amazon, Cursor, Microsoft, OpenAI, Vercel) | 1.0.0 published; 1.1.0 working draft | **The package format.** `harness/` is a plugin: `plugin.json`, `skills/`, `mcp.json`, `${PLUGIN_ROOT}` and `${PLUGIN_DATA}`. harnesspm data lives in the client-extension namespace, as §8 of the standard requires. The standard fixes where each component lives (§6.1), so `skills` in that namespace, which moves a harness's skills to the package-root folder that pnpm reads, is harnesspm's own: an Agent Plugins client does not find skills there ([2.4](02-package-format.md#skills-that-pnpm-links-too)). |
| [Agent Skills](https://agentskills.io/specification) | Agentic AI Foundation (Linux Foundation) | Published; contributed to the foundation in Oct 2026 | **Skills.** `SKILL.md` with `name` and `description`. harnesspm never renames a harness's skill, because `name` must match the folder name. It also reads skills in a `skills/` folder at the root of a package without a harness, and in its group folders, the places pnpm and TanStack Intent read, when the project lists the package. Such a skill that shares a name with a closer one is linked as `<plugin>-<name>`, from a generated copy whose `name` matches the new folder ([3.8](03-resolution.md#38-implicit-harnesses)). |
| [AGENTS.md](https://agents.md/) | Agentic AI Foundation | Widely adopted | **The main instructions output** for every agent that reads it. harnesspm writes a marked block in it. A harness repository's own `AGENTS.md` is also where its owner says how changes are saved. |
| `CONTRIBUTING.md` | Community convention, recognized by GitHub and GitLab | Widely used | **How to propose changes** to a harness repository, read together with its `AGENTS.md` ([08-improving.md](08-improving.md#83-the-owner-decides-how-to-save)). |
| [Model Context Protocol](https://modelcontextprotocol.io/) | Agentic AI Foundation | Published | **MCP servers.** harnesspm does not touch the protocol. It configures servers through the Agent Plugins `mcp.json` format. It serves neither scripts nor skills over MCP, so the Skills extension ([SEP-2640](https://modelcontextprotocol.io/seps/2640-skills-extension)) is not used ([13.16](13-open-questions.md#1316-harnesspm-as-an-mcp-server-rejected)). |
| [llms.txt](https://llmstxt.org/) | Community convention | Widely used on websites, rare in npm packages ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/implicit-harnesses.md#llmstxt)) | **Docs index.** An `llms.txt` in a docs folder is its index: the folder that a harness's `docs` names, or that `implicit` names for a package without a harness. harnesspm does not look for one elsewhere. |
| [JSON Lines](https://jsonlines.org/) | Community convention | Widely used | **Telemetry file handler.** One event per line ([14.1](14-telemetry.md#141-turning-it-on)). |
| [Console Do Not Track](https://consoledonottrack.com/) | Community convention | Used by many command-line tools | **Opting out of telemetry.** `DO_NOT_TRACK=1` stops every event ([14.6](14-telemetry.md#146-opting-out)). |
| [Semantic Versioning](https://semver.org/), [SPDX](https://spdx.org/licenses/), [JSON Schema](https://json-schema.org/) | — | Stable | Versions, licenses and the schemas for `harnesspm.json` and the harnesspm extension. |

## 11.2 What no standard covers yet

| Need | Standard today | What harnesspm does |
| --- | --- | --- |
| Dependencies between plugins | Agent Plugins lists "dependency resolution" as a future consideration | `extends`, resolved through npm |
| Trust, permissions, approvals | Agent Plugins lists "permission and approval UX" as a future consideration | `trust`, hash locks, allow rules only for a package's own scripts |
| Always-on and file-scoped rules | None. Each agent has its own format | Markdown rules with `paths` and `description` frontmatter |
| Hooks | Agent Plugins [PR #89](https://github.com/agentplugins/agent-plugins-spec/pull/89) proposes portable hooks for 1.1. It is open, and one reviewer objects to putting hook execution in the core spec | Hooks in the shape Claude Code and Codex share |
| Sub-agents | None. Claude Code uses Markdown files, Codex uses TOML files | One Markdown file with portable `name`, `description` and body, plus per-agent keys, converted for each agent |
| Scripts for agents | Agent Skills allows `scripts/` inside a skill, with no runner or permission model | Named scripts, one runner, generated permissions. A script can run a command from npm's `bin` field, so a package's command-line tool needs no copy in `harness/` ([5.1](05-executables.md#scripts-that-run-a-bin)) |
| Overrides across packages | None | `exclude` and `replace` by unit ID, and `patch` by Markdown section |
| Harnesses added on top of a repository | None | Added harnesses with two scopes, improved under their owner's rules |
| Events about how agents use a harness | None. [OpenTelemetry](https://opentelemetry.io/) defines how to send telemetry, not what a harness event is | Small JSON events sent to the project's own handler, which can forward them to OpenTelemetry ([14](14-telemetry.md)) |

## 11.3 Proposing upstream

harnesspm is a working example of what Agent Plugins lists as future work. Once harnesspm has real users, the project SHOULD propose:

1. a `dependencies` (or `extends`) field, based on [03-resolution.md](03-resolution.md);
2. a trust and approval model, based on [06-trust.md](06-trust.md);
3. feedback on the hooks proposal, based on running the same hooks in two agents.

## 11.4 Watch list

| Item | Why it matters | Action when it changes |
| --- | --- | --- |
| Agent Plugins 1.1 | May add hooks and other fields | Read the new files. Keep the harnesspm format working during a migration period. |
| Claude Code and Codex reading Agent Plugins directly | harnesspm could then write plugins instead of native files for some units | Re-check [04-outputs.md](04-outputs.md#48-why-native-files-and-not-plugins). |
| A standard for rules | Would replace the harnesspm rule format | Map frontmatter, keep IDs. |
| pnpm and the `skills` CLI linking skills from `node_modules` | Overlaps with harnesspm's skill outputs | Avoid double links. A harness keeps its skills in `harness/skills/`, which they do not read, or names the root `skills/` that pnpm reads ([2.4](02-package-format.md#skills-that-pnpm-links-too)). For every skill of a dependency, harnesspm writes no link where pnpm already links the same folder ([4.3](04-outputs.md#43-project-outputs), note 9). |
| TanStack Intent requiring its allowlist, `package.json#intent.skills` | It records the same decision as `implicit` in `harnesspm.json` | If projects keep the allowlist, read it as consent, so the decision lives in one place. |
| TanStack Intent's `requires` in `SKILL.md` frontmatter: a skill name, a sub-skill as `<skill>/<sub-skill>`, or `<package>#<skill>`, beyond the Agent Skills fields | harnesspm reads it only to name the packages a listed skill needs ([3.8](03-resolution.md#38-implicit-harnesses), rule 8) | If Agent Skills adopts a field for this, read that field too. |
