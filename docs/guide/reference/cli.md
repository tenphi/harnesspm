---
description: Find a command, check its options and see what it changes in your project.
hero: {}
---

# CLI reference

> **In short**
>
> - Run `npx -y @harnesspm/cli` for a project report or setup instructions.
> - Use `--help` for CLI options and `help <package>` for a package’s rules and tools.
> - Put `-C <dir>` before a command to work in another folder.

## Commands

`harnesspm` is the installed command. You can use `npx -y @harnesspm/cli` in its place. It runs the project’s version when available and downloads the CLI otherwise.

| Command | What it does |
| --- | --- |
| `harnesspm` | Print a project report or suggest tasks for the current folder. Changes nothing. |
| `harnesspm init` | [Set up a project](../setup.md). Install the CLI, configure the install script and run the first sync. |
| `harnesspm sync` | Update `AGENTS.md`, the lock and local agent files. See [when files change](#projects). |
| `harnesspm sync --check` | Check committed files and pinned versions without writing. Ignores personal harnesses. |
| `harnesspm sync --write` | Write committed files even in CI. Use this in a job that commits the result. |
| `harnesspm status` | List packages, context size, local file checks, telemetry and pending approvals. Changes nothing. |
| `harnesspm doctor` | Print the same report as `status` and exit with `1` if a check fails. |
| `harnesspm help` | List packages across the project’s workspaces. Outside a project, list CLI commands. |
| `harnesspm help <package>` | Read the package’s rules with patches applied, docs index, tools, MCP servers, skills and hooks. Accepts an npm or plugin name. |
| `harnesspm help <rule ID>` | Read one rule in full. |
| `harnesspm help <tool>` | Show the script’s purpose, usage and run command without running it. |
| `harnesspm why <ID>` | [Trace a unit](../change-upstream.md#find-the-source) to its owner, source and patches. For scripts, check the command and trust status. |
| `harnesspm diff [<ref>]` | [Review upgrades](../use.md#upgrades). Compare package versions, units and changed text with a Git ref or the merge base with the default branch. |
| `harnesspm approve [<package> [--pin]]` | [Review pending tools](../trust.md#trust-a-package) in your own terminal. Apply pending hooks and write access after an agent runs `add`. Naming a package trusts it without a question. `--pin` limits trust to this version. |
| `harnesspm run [--agent <agent> [--paths <patterns>]] <plugin>:<script> [-- args]` | Run a trusted script at the locked version in the current folder. |
| `harnesspm fetch` | Download only the locked harness packages for a job without an install. [Check available integrity data](../use.md#stable-paths). Runs no package code. |
| `harnesspm new <kind> <name>` | [Create a unit](#authors) from a template and add a manifest if needed. |
| `harnesspm new patch <rule ID>` | Copy the rule’s sections into a patch and register it in the manifest or project configuration. |
| `harnesspm check [<folder>]` | Validate a harness and its project entries. Warn about possible secrets and missing script usage. |
| `harnesspm add <source> [--local] [--no-hook]` | [Add a personal or team harness](#people) and print its always-on rules. If your agent runs this, the hook and write access wait for your approval. |
| `harnesspm remove <source> [--local]` | Remove the harness, its outputs and its write access. Keep the session hook as it is unless you remove the last user harness, which removes the hook too. |
| `harnesspm update` | Fetch changes to added harnesses. Skip working copies with uncommitted changes or unpushed commits. |
| `harnesspm mcp [--agent <agent>] <plugin>:<server>` | Start a stdio MCP server for an agent. |
| `harnesspm track --agent <agent>` | Record an event from a harnesspm telemetry hook. |

## Projects

`init` chooses the package manager from the lockfile. It stops before writing configuration if installation fails or the project uses Yarn Plug’n’Play. Run it again to update an older install script.

After setup, [full installs run sync](../setup.md#4-keep-it-current). Two cases leave committed files alone.

- With `CI=true`, `sync` writes local files only. Follow the install with `sync --check` to catch missing changes and unapproved pinned upgrades.
- Without `harnesspm.json` or installed dependencies, `sync` only writes local outputs for added harnesses.

### `-C <dir>`

Use any command from another folder. For example, inspect the package’s instructions in a sibling project.

```shell
npx -y @harnesspm/cli -C ../app help @acme/ui
```

The CLI looks for the nearest `harnesspm.json` up to the Git root, falling back to that root. `run` keeps the caller’s working directory so file arguments still resolve. `HARNESSPM_PROJECT_DIR` identifies the target project. See [working from another folder](../use.md#from-another-folder).

## Authors

`new` accepts `rule`, `skill`, `agent`, `script`, `hook` and `mcp`. For a [library](../share.md#the-smallest-harness), start with a rule and validate it before publishing.

```shell
npx -y @harnesspm/cli new rule usage
npx -y @harnesspm/cli check
```

`new patch` registers a patch in `harness/plugin.json` when the rule comes through the project harness’s `extends`. Otherwise it updates `harnesspm.json`. Both forms of `new` accept `--to <plugin>` to write to an added harness. Include `--entry` to target its entry for this repository.

## People

`add` accepts `github:<owner>/<repo>`, `git:<url>`, `npm:<name>` or a folder path. Use `--local` to scope the harness to one repository and `--no-hook` to skip the `SessionStart` hook. The hook runs `update` and warns if fetching fails. [Review the source before adding it](../add-your-own.md#add-one).

## For agents and hooks

Agents use `mcp` to start a server. Telemetry hooks call `track` automatically. Configure [MCP servers](./package-format.md#mcp-servers) and [telemetry](../telemetry.md) in the harness or project.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success. A pending trust decision or a diff can still return success. |
| `1` | An error, such as an invalid harness or failed check. |
| `2` | `run` refused a script. For a hook the refusal exits `0` and the agent hears about it once per session. |

Read the [CLI specification](https://github.com/tenphi/harnesspm/blob/main/docs/spec/10-cli.md) for the full command contracts.
