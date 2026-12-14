# 5. Executables

**In short**

- A package declares **scripts**: a file in `harness/`, or its own [bin](01-overview.md#15-terms). Agents run them through one command: `npx -y @harnesspm/cli run <plugin>:<script>`, with `-C <dir>` from outside the project. Hooks use the same `run`. MCP servers start through `harnesspm mcp <plugin>:<server>`.
- Hooks and MCP servers are written once and translated for each agent.
- A package can allow only its own scripts. It can always restrict (deny, ask).
- Nothing executable runs unless the project trusts the package ([06-trust.md](06-trust.md)).

## 5.1 Scripts

A script is a command a package ships for agents, hooks or MCP servers to run: a file in `harness/`, or a command from the `bin` field of the package's own `package.json`.

```json
"scripts": {
  "probe": {
    "file": "./dev.harnesspm/scripts/probe.mjs",
    "description": "Capture a story's DOM and computed CSS",
    "usage": "--story <id> [--json]",
    "allow": true
  },
  "inspect": {
    "bin": "uikit",
    "args": ["inspect"],
    "description": "Print a component's props and tokens",
    "usage": "<component> [--json]",
    "answers": [1],
    "allow": true
  }
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `file` | one of `file` and `bin` | Path inside `harness/`, starting with `./`. |
| `bin` | one of `file` and `bin` | The name of a command in the `bin` field of the package's own `package.json`, the one next to `harness/`. See [Scripts that run a bin](#scripts-that-run-a-bin). |
| `args` | no | Only with `bin`. Arguments that go before the caller's, such as `["inspect"]` for a subcommand. |
| `description` | no | Shown to the agent in the script list. Without it, the script is hidden from the agent and only hooks and MCP servers use it. |
| `usage` | no | The arguments and options the script takes, such as `--story <id> [--json]`, or `""` when it takes none. One line or several. `harnesspm help <plugin>:<script>` prints it with the run command, without running the script, so an agent learns the options also without an install ([10.1](10-cli.md#help-for-a-package-a-rule-or-a-tool)). Without it, `help` says that no usage is declared, and `harnesspm check` warns about a script that has a `description`. |
| `answers` | no | Exit codes from `1` to `255` that are **answers**, not failures, such as `[1]` for a lint that exits `1` when it finds problems, or `[2]` for a hook that exits `2` to block the agent. A `run` event then has `outcome` `answer` for them, not `failed` ([14.2](14-telemetry.md#142-events)), and `help <plugin>:<script>` prints them. Without it, every non-zero exit is a failure. |
| `allow` | no | The producer suggests that agents may run it without asking. Takes effect only when the consumer trusts the package. See [5.4](#54-permissions). |

`description`, `usage`, `answers` and `allow` work the same for both kinds of script.

### Scripts that run a bin

Many packages already ship a command-line tool in `bin`, which people and CI use. A script can run it as it is, so the package needs no wrapper file in `harness/`.

- `bin` names the command as `package.json` lists it. npm's string form, such as `"bin": "dist/cli.js"`, is one command named after the package, without its scope: `@acme/ui` gives `ui` ([npm](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#bin), [research](https://github.com/tenphi/harnesspm/blob/main/docs/research/package-managers.md#a-packages-own-command)).
- `args` go first. With `"args": ["inspect"]`, `harnesspm run uikit:inspect -- Button --json` runs the command with `inspect Button --json`.
- The command's file must be inside the package. `run` refuses one outside it, and `check` fails on it.
- npm always packs the files that `bin` names ([npm](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#files)), so the file ships once it is built. In a source checkout it can be a build output that does not exist yet, such as `dist/cli.js`: `check` warns and does not fail, and `run` says to build the package. A missing file that git does not ignore is no build output, so `check` fails on it: most likely the path in `package.json` is wrong. In a dependency or an added harness, `sync` warns about a missing file: a harness added from git or a folder holds no build output.
- A [project entry](07-added.md#72-example) has no `package.json`, so its scripts use `file`.

Agents still call it through `harnesspm run`, not by the command's name. So it gets what a file script gets: the trust and lock checks, hooks, telemetry, `-C` and [fetched packages](01-overview.md#15-terms). Permission rules match the one prefix of [5.4](#54-permissions). harnesspm never writes an allow rule for the bare command: where the project does not install it, `npx <command>` may download an unrelated package of that name ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/package-managers.md#package-name)).

The lock records which command and file a bin script runs, and its `args`. For a dependency, it also records the file's text. The project's own bin, and a workspace's, is often a build output that git ignores, so its text would change the lock at every build. Git and the project's review cover the code it is built from, not the file it runs ([6.3](06-trust.md#63-the-lock)).

### The runner

Every script runs through one command:

```bash
npx -y @harnesspm/cli run uikit:probe -- --story Button
npx -y @harnesspm/cli -C work/app run uikit:probe -- --story Button   # from outside the project
```

The runner:

1. finds the package through the stable path in `node_modules/.harnesspm/pkgs/`, so the installed version always runs. A project without an install uses its [fetched packages](01-overview.md#15-terms) instead. When it has neither, the runner says so and names both `harnesspm fetch` and the project's install, never `No script`;
2. refuses the script when its package is not trusted, when the installed version differs from the lock, or when a `"pin"` package has a version nobody approved. For a version that differs, the refusal names both remedies: reinstall the dependencies when the install is out of date, as in a cached cloud environment, or run `harnesspm sync` when the lock is. A sync on an old install would write its versions into the lock. A person gets the refusal with exit `2`. A hook's call (`--agent`) exits `0` instead: the agent gets the refusal once per session, as `hookSpecificOutput.additionalContext` on the events that take it (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`), and later calls say nothing. Exit `2` would repeat the refusal after every edit, block every prompt or tool call that the hook matches, the install that fixes it too, and keep a `Stop` hook's session from stopping. A marker in the system's temporary folder, keyed by the session, the project and the package, says it was said. Without a session ID, every call says it. Rules that must hold belong in deny rules ([5.4](#54-permissions)), which no refusal turns off;
3. picks the file and its interpreter. A bin script's file is the one that its command names in the package's `package.json`. A command that `package.json` does not list, a file outside the package, or a file that does not exist stops the run with exit `1`, and the message names the bin and `package.json`. The interpreter is `node` for `.js`, `.mjs` and `.cjs`, `sh` for `.sh`, and otherwise the file itself, which starts through its own `#!` line. A package manager can drop the executable bit: Yarn 4 does on an upgrade in place ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/package-managers.md#the-cli-files-mode)). So a file that is not executable and whose first line is a `#!` line that starts `node`, such as `#!/usr/bin/env -S node --flag`, runs with `node` and that line's options;
4. runs the script in the caller's folder, also with `-C`, so file arguments stay valid. A bin script gets its `args` before the caller's arguments;
5. sets these environment variables:

| Variable | Value |
| --- | --- |
| `PLUGIN_ROOT` | The package's `harness/` folder (same meaning as in Agent Plugins) |
| `PLUGIN_DATA` | `~/.harnesspm/data/<plugin name>/`, kept across updates (same meaning as in Agent Plugins) |
| `HARNESSPM_PROJECT_DIR` | The project root: the project that `-C` names, or the one harnesspm started in |
| `HARNESSPM_AGENT` | `claude`, `codex`, or empty when a person runs it. harnesspm puts it into the hook and MCP commands it writes, and reads the agent's marker for a script an agent runs ([06-trust.md](06-trust.md#62-trusting-a-package), rule 4). |

The runner must start fast, because hooks call it on every matching tool call. A hook's call about a file that its `paths` rule out, or a file outside its project ([4.10](04-outputs.md#410-sessions-that-start-in-a-parent-folder)), ends before the runner resolves the harness, and is not a run ([5.2](#52-hooks)). With telemetry on, the runner sends a `run` event to the project's handler when the script ends, and when it refuses one ([14.2](14-telemetry.md#142-events)). With `-C`, that is the named project's handler.

A fetched package has no dependencies of its own. A self-contained script runs from it. When a script there fails to load a package (Node.js's `ERR_MODULE_NOT_FOUND` or `MODULE_NOT_FOUND`), the runner passes the script's own error through and ends with a line that says the script needs the project's install, with the command. stdout streams as it is.

Why a runner instead of file paths:

- one command works with every package manager and folder layout;
- permission rules match one stable prefix in both agents;
- hooks, MCP servers and skills use the same command, so a `SKILL.md` works on every machine.

Why scripts are commands and not tools of an MCP server: [13.16](13-open-questions.md#1316-harnesspm-as-an-mcp-server-rejected).

## 5.2 Hooks

Claude Code and Codex use nearly the same hook model: event → matcher → command, JSON on stdin, exit code `0` to continue and `2` to block with the reason on stderr. harnesspm's format keeps that shape.

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "id": "check-styles",
        "matcher": { "claude": "Edit|Write" },
        "run": "check-styles",
        "paths": ["**/*.{ts,tsx}"],
        "timeout": 30
      }
    ]
  }
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `id` | yes | Unit name. The ID becomes `<plugin>:hooks/<id>`. |
| `run` | yes | A script name from `scripts`. harnesspm writes the full command for each agent. |
| `matcher` | no | A string for both agents, or an object with a `claude` key, a `codex` key or both. With an object, the hook is written only for the agents it names. Tool names differ between agents (for example, file edits), so an object is common. Without a matcher, the hook matches every tool in both agents. |
| `paths` | no | Patterns from the project root, as a file-scoped rule's `paths` ([2.5](02-package-format.md#25-rules)), with braces such as `*.{ts,tsx}`. The hook then runs only for a tool call about a matching file: one whose JSON names it in `tool_input.file_path` or `notebook_path`. A call that names no file, such as a Codex `apply_patch` or a `Bash` command, still runs it, and the script decides. Only `PreToolUse`, `PostToolUse` and `PermissionRequest` hooks take it. |
| `timeout` | no | Seconds. |

harnesspm writes each hook as `<prefix> run --agent <agent> <plugin name>:<script>`, with `--paths <patterns>` after the agent for a hook with `paths`. In a project, the prefix is `node` with the CLI file that the project installed, `<project>/node_modules/@harnesspm/cli/dist/cli.js` (the `bin` of its package.json), as an absolute path, when it exists. Until harnesspm 1.0, the same file under the earlier name, `@tenphi/harnesspm`, counts too ([10.1](10-cli.md#moving-from-tenphiharnesspm)). `node` runs the file whatever its mode: Yarn 4 drops the executable bit on an upgrade in place ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/package-managers.md#the-cli-files-mode)). npx costs about 0.4 seconds per call, and an agent waits for a hook on file edits at every edit ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#settings-hooks-permissions)). Hooks are in per-machine files, so an absolute path is fine there. Without that file, and on Windows, the prefix is `npx -y @harnesspm/cli`, or `npx -y @harnesspm/cli` where the project does not depend on harnesspm. User-level files serve every repository, so they always use `npx -y @harnesspm/cli`. The same prefix starts stdio MCP servers ([5.3](#53-mcp-servers)) and harnesspm's telemetry hooks ([14.4](14-telemetry.md#144-agent-events)).

### Hooks that cannot run

The installed CLI file can be missing while the hooks are written: before the install, after `node_modules` is removed, or during a reinstall. Node.js would then fail every matching tool call with a stack trace, and the checks would be off without the agent knowing. So:

1. **A test first.** A hook command that starts the CLI file begins with `[ -f <cli file> ] || exit 0;`. While the file is missing, the call ends with exit `0` and says nothing. The test is built into the shell, so it costs about nothing. Agents start hook commands through a shell: Claude Code with `sh -c`, and Codex with the user's `$SHELL -lc` ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#settings-hooks-permissions)). `[`, `||` and `;` work in sh, bash, zsh and fish, but not in nushell, xonsh or PowerShell. So harnesspm writes the test only where the `$SHELL` of the sync is sh, bash, zsh, dash, ksh, mksh, ash, yash, fish or busybox, or not set. Hooks are per machine, so that is the shell that runs them.
2. **One notice per session.** Where the project's hooks start the CLI file after the test, harnesspm also writes a `SessionStart` entry, `[ -f <cli file> ] || echo '<notice>'`, for each agent that gets a hook. Its notice says that the hooks of the project, by its absolute path, are off until its dependencies are installed. Both agents add a `SessionStart` hook's plain stdout to the agent's context. The entry runs no package code, so a model run writes it too ([06-trust.md](06-trust.md#62-trusting-a-package), rule 4), but only with a hook it keeps. When the project and a harness added for it both have hooks, only the project's group writes the notice, so neither removes the other's.
3. **A refusal goes on.** The runner tells the agent once per session and exits `0` ([5.1](#51-scripts)).
4. **Failures never block.** harnesspm writes no `onFailure` field, so Claude Code's default holds: a hook that fails lets the action go ahead ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#settings-hooks-permissions)). A broken check must not stop edits.

### Hooks for some files

A hook with `paths` starts no process for other files where an agent can say so, and the runner checks the rest:

- **Claude Code** gets one handler per tool and pattern, each with an `if` condition, such as `"if": "Edit(//home/me/app/**/*.tsx)"`. Claude Code starts no process for a call that no condition matches ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#settings-hooks-permissions)). An `if` holds exactly one rule, an `Edit` rule matches the `Edit` tool only, and the rule syntax reads no braces ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#settings-hooks-permissions)), so harnesspm writes a handler for each tool of the matcher and each pattern after it expands braces. The handlers share one command. A call starts each handler whose condition it matches, so a file that matches two patterns, such as `**/*.ts` and `/src/**`, runs the hook twice: a package keeps its patterns apart, as file extensions are. `//` anchors a rule at the project's absolute path, because a `/` would anchor it at the folder the session started in. harnesspm writes conditions only when the matcher lists file tools by name (`Read`, `Edit`, `Write`, `NotebookEdit`; `MultiEdit`, which current versions no longer have, gets none), on a tool event, and not on Windows or for a project path that the rule syntax would read as a pattern. Otherwise the hook gets one handler without a condition. Conditions need Claude Code 2.1.85 or later, and match file paths correctly from 2.1.176.
- **Codex** has no such field. Its hook runs, and the runner decides.
- **The runner** checks `--paths` before it resolves the harness: it reads the hook's JSON, and a call about a file outside the patterns, or outside the project, ends with exit `0` and no `run` event. This is the check for Codex, for a matcher that a condition cannot narrow, and for any Claude Code version that ignores `if`: 2.1.84, before `if` came, accepts the field, runs each handler for every call its matcher matches, and starts handlers with one command once per call ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#settings-hooks-permissions)). A file matches by the path the agent names and by its real path, so a folder linked into the project, or a project opened through a link, never skips a call that a condition let through. A pattern that is not valid skips nothing, and `check` reports it.
- **Older runners.** A harnesspm before 0.19.0 would take `--paths` for the script's name and fail every call. So harnesspm writes `--paths` only when the project installed 0.19.0 or later, or installed none, as npx then fetches the latest. Otherwise Claude Code still gets the conditions. User-level hooks start harnesspm through npx, which runs a project's own install when it has one, of any version, so they get neither, and run for every file.

`paths` and `if` only skip calls of the same script. So a hook that gains them grants nothing new, and a model run writes it over the hook a person granted ([06-trust.md](06-trust.md#62-trusting-a-package), rule 4).

### Events

Portable events, supported by both agents: `SessionStart`, `SessionEnd`, `UserPromptSubmit`, `PreToolUse`, `PermissionRequest`, `PostToolUse`, `PreCompact`, `PostCompact`, `SubagentStart`, `SubagentStop`, `Stop`.

harnesspm writes a hook only for the agents that support its event.

### Contract for hook scripts

1. The script reads the agent's own JSON on stdin. `HARNESSPM_AGENT` says which agent sent it.
2. Exit `0` continues. Exit `2` blocks, for events that support blocking, with the reason on stderr.
3. JSON on stdout, such as `hookSpecificOutput.permissionDecision`, follows the agent's own format.
4. A hook may run in a session that starts in a parent folder ([4.10](04-outputs.md#410-sessions-that-start-in-a-parent-folder)). harnesspm then runs it in its project, as in a session there, and does not run it for a file outside the project, which such a session also edits. A file the hook's JSON does not name, such as in a Codex `apply_patch`, reaches the script: it checks `HARNESSPM_PROJECT_DIR`.
5. With `paths`, the script still gets calls that name no file. It keeps its own check for them.

Agent Plugins has an open proposal for portable hooks ([PR #89](https://github.com/agentplugins/agent-plugins-spec/pull/89)). If it becomes part of the standard, harnesspm reads the standard file as well and keeps its own format working during a migration period.

## 5.3 MCP servers

MCP servers use the Agent Plugins `mcp.json` format.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
  "mcpServers": {
    "docs": {
      "type": "stdio",
      "command": "node",
      "args": ["${PLUGIN_ROOT}/dev.harnesspm/scripts/docs-mcp.mjs"]
    },
    "figma": { "type": "streamable-http", "url": "https://example.com/mcp" }
  }
}
```

harnesspm writes each server under the name `<plugin name>-<server>`, such as `uikit-docs`. For a server from the project, an added harness or a trusted package, it also writes an allow rule for its tools in Claude Code (`mcp__uikit-docs`), because MCP tool calls ask for approval even in cloud sessions. A trusted server already runs the package's code, so its tools need no opt-in of their own. Codex gets no rule.

- **stdio servers** are written as `harnesspm mcp uikit:docs`, with the prefix that hooks use ([5.2](#52-hooks)). The runner expands `${PLUGIN_ROOT}` and `${PLUGIN_DATA}`, sets the environment from [5.1](#51-scripts) and starts the server. Both agents get the same command.
- **Remote servers** are written as they are. Secrets never go into `mcp.json`. Authentication stays with the agent.

## 5.4 Permissions

A dependency MUST NOT be able to grant itself broad rights. harnesspm writes allow rules only for units from the project, an added harness or a trusted package, and only for three things: skills, scripts with `"allow": true`, and MCP servers ([5.3](#53-mcp-servers)). Deny and ask rules pass through freely.

**Skills get an allow rule to run unattended.** Outside cloud sessions, Claude Code asks before it invokes a skill, and a headless run denies the call. For each skill from the project's own harness, an added harness or a trusted package, harnesspm writes `Skill(<name>)` into `permissions.allow`. The `allowed-tools` field inside a `SKILL.md` does not replace this: it only pre-approves tools while the skill runs. In cloud sessions the rule changes nothing ([5.5](#55-what-the-agents-still-decide)).

**Scripts get an allow rule when they ask for one.** When a script has `"allow": true` and the consumer trusts the package, harnesspm writes:

| Agent | Rule |
| --- | --- |
| Claude Code | `Bash(npx -y @harnesspm/cli run uikit:probe *)` in `permissions.allow` |
| Codex | `prefix_rule(pattern=["npx", "-y", "@harnesspm/cli", "run", "uikit:probe"], decision="allow")` |

An allow rule keeps the npx form of the tool line ([4.6](04-outputs.md#46-managed-blocks)), also where hooks start the installed CLI file, because it must match the command the agent types. For a project's own and its dependencies' scripts, harnesspm also writes the rule for the bare form, `npx harnesspm run uikit:probe`, until 1.0, because some packages' text still types it. Inside the project, npx runs the installed command for it. The forms run the same unit, and so does `npx -y @tenphi/harnesspm run uikit:probe` under the earlier package name ([10.1](10-cli.md#moving-from-tenphiharnesspm)). So a model run that had one may write another ([06-trust.md](06-trust.md#62-trusting-a-package), rule 4). From outside the project, with `-C`, no allow rule applies: the session's own settings decide.

**Deny and ask rules** only restrict. They are written as command prefixes:

```json
{
  "deny": [["git", "push", "--force"]],
  "ask": [["npm", "publish"]]
}
```

| Neutral | Claude Code | Codex |
| --- | --- | --- |
| `deny` | `Bash(git push --force *)` in `permissions.deny` | `prefix_rule(…, decision="forbidden")` |
| `ask` | `Bash(npm publish *)` in `permissions.ask` | `prefix_rule(…, decision="prompt")` |

## 5.5 What the agents still decide

harnesspm adds a gate. It does not remove the agents' own gates:

| Agent | Own gate |
| --- | --- |
| Claude Code | Allow rules in the untracked `.claude/settings.local.json` apply without the workspace trust step, because the file belongs to the person. harnesspm's trust is the main gate here. |
| Claude Code cloud sessions | A platform rule approves built-in tools, even in default mode, but not MCP tools. Deny rules from settings still apply and win. The gates are harnesspm's trust, which decides which hooks, MCP servers and scripts exist, the lock check in `harnesspm run`, and deny rules. |
| Codex | Project `.codex/` files load only when the project is trusted. Each hook is reviewed by its hash in `/hooks`. |
