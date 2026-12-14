# 13. Open questions

**In short**

- 13.1 to 13.9 and 13.16 are **decided**. They stay here as a record of why. A cloud probe settled 13.8.
- 13.10, 13.11 and 13.13 to 13.15 are **open**. Each names the test or signal that settles it. Part of 13.13 is decided.
- 13.12 lists options that were removed and may come back.

## Decided

### 13.1 Memory

"Memory" here means everything a person wants agents to know that should live outside a project's repository: how they work, context, how their projects relate. It is the content of a person's own added harness ([07-added.md](07-added.md#71-what-goes-in-it)). Agents keep it current by improving that harness ([08-improving.md](08-improving.md)).

Notes that Claude Code or Codex save by themselves (Claude Code auto memory, Codex memories) are part of each agent's own harness. harnesspm does not move or merge them.

### 13.2 Partial edits of rules

**Decision:** rules can be patched by Markdown section ([02-package-format.md](02-package-format.md#25-rules)). A patch replaces, adds or removes sections and keeps the rest. Upgrades that change a patched section are reported.

Variables and slots were the other options. A patch covers the same cases, including "change a few words", when authors split rules into small sections. One mechanism is enough. Patches work on rules only. `replace` works on rules and skills, the units people adapt as text. Extend patches to skills if people start replacing whole skills to change one step.

### 13.3 Extension namespace

**Decision:** `dev.harnesspm`. The namespace cannot change, because every published harness uses it as a folder name.

### 13.4 Sub-agents for Codex

**Decision:** sub-agents are written for both agents. Codex reads custom agents from `.codex/agents/*.toml` and `~/.codex/agents/` ([research/agent-capabilities.md](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md)). The format is in [02-package-format.md](02-package-format.md#26-sub-agents).

### 13.5 Plugin output mode

**Decision:** not in v1. Native files work in Claude Code cloud sessions, which do not install repository-declared plugins, and they show up in pull request review. Revisit if cloud sessions start installing such plugins, or as an option for local-only use. Codex Cloud may need one: see 13.12.


### 13.6 CI without an install

**Decision:** `harnesspm fetch` downloads only the harness packages in the lock and fills `node_modules/.harnesspm/pkgs/` ([04-outputs.md](04-outputs.md#42-stable-package-paths)). The lock records each package's tarball URL and integrity for this, from `package-lock.json`, `pnpm-lock.yaml` or Yarn 1's `yarn.lock` ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/package-managers.md#lockfiles)). Without a URL, `fetch` downloads `<name>@<version>` from the registry. Without integrity, as with Yarn 2 and later, it says for each package that the download is not checked. `run`, `mcp` and `help` use the fetched packages too, so an agent can use a clone's self-contained tools before the clone is installed ([10-cli.md](10-cli.md#-c-dir)).

### 13.7 Team lock on rules (rejected)

A team cannot mark a rule as one a person cannot exclude. Nothing could enforce it on a person's machine, and `harnesspm status` already shows the changes that added harnesses make.

### 13.8 Committed Claude Code settings (settled)

Not needed. A cloud probe in November 2026 showed that a `.claude/settings.local.json` written in the clone, also by a `SessionStart` hook, is read in the same session: its `env` applies and its hooks fire. Team hooks and permissions stay in that per-machine file.

### 13.9 Upgrade report

**Decision:** `harnesspm diff [<ref>]` ([10.1](10-cli.md#101-projects)). The diff of the block and the lock says which units changed, by hash, but not how. `diff` compares the lock at the reviewed commit with the current one and prints the text of each unit that a new version changed, from the old version's tarball. So a reviewer reads a rule's new wording, or a trusted script's new code, without opening the package. The project's own units are left to `git diff`, which shows them already.

### 13.16 harnesspm as an MCP server (rejected)

**Decision:** scripts stay commands that agents run with `harnesspm run` ([5.1](05-executables.md#51-scripts)). harnesspm does not serve them as tools of an MCP server of its own, and does not serve skills over MCP. A package that needs MCP, for state across many calls or a remote service, ships its own server ([5.3](05-executables.md#53-mcp-servers)).

Why ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/cli-or-mcp.md)):

- **One interface.** A command serves the model, hooks, CI, people and `` !`command` `` in a `SKILL.md`. An MCP tool serves only the model, so harnesspm would keep both.
- **Fewer prompts.** Claude Code cloud sessions approve shell commands by themselves, but ask before each MCP tool call.
- **The sandbox.** Claude Code's Bash sandbox covers `harnesspm run`. Local MCP servers run outside it, with the person's full access.
- **Ready at once.** A command works from the first call, also in a repository that arrives during a session ([7.7](07-added.md#77-repositories-that-arrive-during-a-session)). An MCP server that a setup script added did not load in the first cloud session.
- **Skills stay files.** Claude Code supports skills over MCP only as a beta, not in cloud sessions or `claude -p`, and such skills cannot use `allowed-tools` or `` !`command` ``. A package's skills are the same for everyone who installs a version, the case Claude Code's docs give to skills in files.
- **Tokens decide little.** Claude Code loads MCP tool definitions on demand. harnesspm already discloses tools step by step: a line in the block, then `help <package>`, then `help <plugin>:<script>` ([10.1](10-cli.md#help-for-a-package-a-rule-or-a-tool)).

An MCP server would add typed inputs, a tool list that changes during a session, and agents without a shell. **Signal:** a scenario needs harnesspm's tools in an agent without a shell. **Then:** add a thin MCP adapter over `run`, with the same trust and lock checks. The command stays the main interface.

## Open

### 13.10 Structured project relations

A person's notes describe how repositories relate, such as "UI Kit builds on Tasty". v1 keeps them as plain notes. **Signal:** a real task needs harnesspm itself to act on relations, such as finding local clones of related repositories.

### 13.11 Agent behavior not confirmed yet

Every ❓ in [research/agent-capabilities.md](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md) that v1 relies on must be tested, and the 🔍 rows behind [9.5](09-cloud.md#95-what-real-sessions-confirmed) checked again. The Codex Cloud rows are out of scope (13.12), except the setup repository's ([9.6](09-cloud.md#96-codex-cloud)). Settled so far:

- Yarn 4 runs `postinstall` but not `prepare`, so `init` uses `postinstall` in a private package ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/package-managers.md)).
- Codex marks commands its model runs with `CODEX_CI=1` and `CODEX_TOOL_CALL_ID`, so rule 4 in [6.2](06-trust.md#62-trusting-a-package) covers Codex too.
- Codex reads `developer_instructions` from a trusted project's `.codex/config.toml`.
- A real agent improves a harness the intended way. A headless Claude Code run, asked to fix a dependency's rule for the team, used the `harnesspm-improve` skill, `why`, `new patch` and `sync`; asked to remember a preference for all projects, it wrote a rule into the person's added harness with `new rule --to` and saved it the way that harness's `AGENTS.md` said: a commit with the required prefix, pushed to `main` ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#claude-code)).
- Telemetry's agent events work in a headless Claude Code run, and a project rule built from the template in [14.8](14-telemetry.md#148-reporting-harness-problems) led the agent to report a failing harness tool with `harnesspm why` output, unprompted ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#claude-code)).
- In a hook's `if`, Claude Code reads no braces, and a rule matches a file by the path the tool names and by its real path, so the conditions of [5.2](05-executables.md#52-hooks) hold through links. Hooks and commands see the same `CLAUDE_CODE_SESSION_ID` in headless runs, also after a resume; interactive sessions on macOS stay open ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#settings-hooks-permissions)).
- Claude Code 2.1.84, before `if` came, accepts it and runs each handler, and one command once per call, so the runner's `--paths` check covers it. A hook written during a session runs from the next tool call in headless runs. A rewritten `CLAUDE.local.md` reaches the session at the next tool call when it loaded on demand, and at the next resume when it is the start folder's ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#outside-the-start-folder)).
- A headless Claude Code run uses what harnesspm writes: hooks, allow and deny rules, local-scope MCP servers, sub-agents, and skills linked from inside or outside the repository ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#claude-code)). Codex outputs are checked only against its source and docs, because no Codex CLI was available.

### 13.13 The reviewed state in hook runs

A hook run may add entries ([6.2](06-trust.md#62-trusting-a-package), rule 4). So the `SessionStart` hook that `harnesspm add` installs ([7.5](07-added.md#75-applying-in-every-repository)) grants what the working tree holds, including an agent's edit from an earlier session. Checks 1 and 2 of the reviewed state could apply to hook runs too, but that changes what a hook run may grant.

**Decided for now:** a hook run keeps granting, and says so. When it adds the repository's entries outside the reviewed state, it records which and why; the `sync` event carries them in `granted`, and `status` lists them until the repository is as reviewed again or a person runs `sync` or `approve` (6.2, rule 4). **Signal:** that record, or the event, shows an agent's own harness edit granted through the hook in a real session. **Then:** apply the reviewed-state check to the repository's entries in hook runs.

Since the hook runs `update`, it also grants what arrives through a fetch: a push to an added harness's remote is granted at the next session start, as `"trust": true` grants a team package's upgrade. **Decided:** `add` stays the trust decision for a source and its future pushes. A person's own harness is where agents save what they learn ([08-improving.md](08-improving.md)): holding its pushes would stop that loop at every session, and a cloud session gives the person no terminal to approve them. Holding such entries for one run would not last anyway, because the next session's hook grants what the working copy then holds. A lasting hold needs a per-source record of the commit a person last granted, much like the lock records a `"pin"` approval. **Signal:** people add harnesses whose pushes they do not control, beyond an npm source with a fixed version. **Then:** record the granted commit per git source, and hold executables that arrive through the hook until `approve`.

### 13.14 Entry hooks in a parent folder

A session that starts in a parent folder reads the project entries' rules and skills, but not their hooks and permissions, which sit in each repository's `.claude/settings.local.json` ([4.10](04-outputs.md#410-sessions-that-start-in-a-parent-folder)). Writing them into the parent folder's settings would make them apply to every repository below it, as the projects' own hooks already do there with `-C` and a check of the edited file. **Signal:** a person needs an entry's hook, such as a lint on edit, in sessions with several repositories. **Then:** write entry hooks into the parent folder's settings with `-C <repository>`, as 4.10 does for projects, and leave entry permissions in the repository.

### 13.15 Clones inside a git repository

Some people keep clones inside another repository, such as in a folder that their own harness's repository ignores. A sync in the outer repository, and the `SessionStart` hook that runs one there, apply added harnesses only to that repository, so such a clone gets its project entry only from `-C <clone> sync`, and keeps old rule text after the harness changes ([7.7](07-added.md#77-repositories-that-arrive-during-a-session)). A sync in a git repository could also look into the git repositories right below the folders it ignores, as a parent folder's sync does for the folders right below it ([4.10](04-outputs.md#410-sessions-that-start-in-a-parent-folder)). **Signal:** people keep clones inside a repository even with the side-by-side layout documented, and their entries go stale. **Then:** apply the added layer to git repositories inside the folders that the outer repository ignores, one level down, as 4.10 does.

## 13.12 Removed in review

| Removed | Why | Comes back if |
| --- | --- | --- |
| Four layers, with a global personal layer below dependencies | Hard to explain. Three layers and two scopes say the same thing. | A real case needs a person's defaults that team rules override by ID. |
| `include` and `self` in `harnesspm.json` | No scenario needed them. `exclude` covers narrowing. | A project needs an allowlist. |
| Committed Claude Code settings and `.mcp.json` entries | Two rules for two agents. Now: commit only the block and the lock. | Per-machine settings stop working (13.8). |
| `AGENTS.override.md` as a copy of `AGENTS.md` for Codex | Copies go stale. `developer_instructions` adds rules of added harnesses without a copy. | `developer_instructions` is not read from project config. |
| `harnesspm personal save`, `push`, `pull`, `diff`, `status`, `extend` and a patch outbox | harnesspm does not need to wrap git. The owner's rules decide how changes are saved, and agents have their own git tools. | Agents turn out unable to follow owner rules reliably. |
| A folder picked up automatically as an added harness | One more rule to learn. `add --local` does the same. | — |
| A separate lock for added harnesses | Added harnesses follow their branch or range. | People need reproducible setups of added harnesses. |
| Variables and slots in rules | Patches by section cover the same cases with one mechanism. | Patches copy most of a rule to change a word. |
| Options without a scenario: `agents` in `harnesspm.json`, `sync --no-local`, the hook field `agents`, `docs` as an object with `exclude`, a package-root `skills/` folder in a harness package | Each had a simpler equivalent or served no scenario. A package without a harness gets its root `skills/` read through `implicit` (S23, [3.8](03-resolution.md#38-implicit-harnesses)). | A scenario needs one of them. |
| A "personal layer" with `personal add`, `remove`, `update`, `sync --personal` and `new --personal` | A team's harness on top of a repository works the same way as a person's own. One general mechanism, "added harnesses", covers both, and `sync` itself handles repositories that do not use harnesspm. | — |
| Approving a `"pin"` package unit by unit, by hash | A script's hash misses the code it imports. Approving a version is simpler and covers it. | A team needs to approve part of a release. |
| Built-in telemetry adapters for vendors, such as Linear, PostHog or an OTLP client | One general mechanism, a command or a file, covers every vendor. Vendor code in harnesspm would need its own updates, secrets and trust rules. | Many projects copy the same handler. |
| A `harnesspm report` command with handlers chosen by the project | Reporting is the project's own rule ([14.8](14-telemetry.md#148-reporting-harness-problems)). Agents file reports with their own tools, and `harnesspm why` already gives the details. | Agents often lack a tool to file with, or reports need the same fields every time, or need counting. |
| Codex Cloud support, beyond an added harness that a setup repository applies ([9.6](09-cloud.md#96-codex-cloud)) | Its agent runs outside the task's VM. In a probe, no file written in the VM during a task reached it, and skills came only from cloud plugins ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#cloud)). A setup step that prepares files never reached a task in five tries; a setup repository's script later got an added harness's rules and skills to a task. Hooks need a managed source there, because nobody can trust them in `/hooks`. Codex on a person's computer stays supported. | A task is shown to get the repository's own skills from the setup, or harnesspm gains a Codex plugin output (13.5). |
| Committed docs copies, so that a clone has them without an install and without npm access | Copies on each machine serve every clone that runs `sync` or `fetch` ([4.3](04-outputs.md#43-project-outputs), note 8). Committed, they add megabytes to a repository, change with every upgrade of a package, and reach formatters and linters, and principle 2 in [4.1](04-outputs.md#41-principles) commits only what reviewers need. | A team's agents work in clones with neither an install nor access to the npm registry. |
| Reading a dependency's `llms.txt` by itself | In a survey, 1 of 640 popular packages shipped one, Next.js in `dist/docs/`, and none at the package root ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/implicit-harnesses.md#llmstxt)). There is no fixed place to look. The report names the folder of one, and a project names it in `implicit`, where its `llms.txt` is the index. | Packages ship `llms.txt` at a fixed place, such as the root. |
| Reading a dependency's `docs/` folder by itself | The folders mix user docs, rule pages and one-page stubs ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/implicit-harnesses.md#docs-folders)). Each adds a line to the always-on block and a copy on every machine. The report names them with their number of pages, and a person decides. | A convention marks the docs meant for agents. |
| A dependency's own `AGENTS.md` or `CLAUDE.md` as rules | Of 10 that packages ship, 7 speak to users' agents and 3 to contributors, and nothing in a file says which ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/implicit-harnesses.md#agentsmd-and-claudemd)). Each is written as always-on text, and nothing implicit is always on. A project names a useful one as docs in `implicit`. | A convention marks the audience, or many projects name the same files. |
| Always-on rules, scripts, hooks and MCP servers from an implicit harness | Nothing implicit may run or be always on. The package never declared them for harnesspm, and `check` never validated them. Such a package can ship a harness. | — |
| Implicit harnesses of the whole tree, and following a skill's `requires` by itself | Every skill costs context on every turn, so the project names each package, a transitive one too ([3.8](03-resolution.md#38-implicit-harnesses), rule 2). The survey's only skill that came through the tree alone, `get-tsconfig` through Astro, had nothing to do with the project's code. TanStack Intent's `requires` names whole skills, not the part a skill uses, so `sync` names the package and the project decides (rule 8). | Projects add every package that `requires` names anyway. |
| Skills whose `name` holds their group, such as Redux Toolkit's `build-modern-redux-apps/modern-redux` | Agent Skills names allow no `/`, and the name must match the folder. harnesspm reads valid skills in group folders, as TanStack Router's `skills/compositions/router-query` ([3.8](03-resolution.md#38-implicit-harnesses), rule 6), and leaves these out with a warning. Linking them under their folder's name would change a name that the package's own text may use. | Agent Skills allows such names, or projects ask for Redux Toolkit's skills. |
| `implicit` in a harness's `plugin.json`, so a library passes on its dependencies' material | Consent, like trust, never passes through `extends` ([6.1](06-trust.md#61-what-needs-trust)). A library can put what its users need in its own harness. | Libraries copy a dependency's skills into their harness to pass them on. |
| Overlay packages that cover another package within a version range, as DefinitelyTyped does for types, with a `covers` field in `plugin.json` that names the package and its versions | Who keeps an overlay in step with the versions it covers, and how consent and trust reach it, needs real cases. Until then a harness for a package someone does not own is an ordinary package with a harness, with the package in `peerDependencies` at the versions it fits, and a person adds an added harness. | Several projects keep the same rules or skills for one package that ships no harness. |
| A skill that drafts a harness for a dependency and offers it upstream | A harness is its owner's to write, under the owner's rules ([8.3](08-improving.md#83-the-owner-decides-how-to-save)), and a draft needs someone who knows the package. `harnesspm-export` already guides an owner. | Owners of packages that projects often list in `implicit` ask for such drafts. |
