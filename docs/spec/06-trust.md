# 6. Trust and lock

**In short**

- Text units (rules, docs, skills, sub-agents) need no trust. Executable units, allow rules, and the keys in skills and sub-agents that run code or skip a prompt do.
- A project trusts a package in `harnesspm.json`. A person's `harnesspm approve` asks about each package at their terminal and writes the answers there. Adding a harness on top is the person trusting it. Trust never passes through `extends`.
- An agent never grants permissions through harnesspm: new allow rules, hooks and MCP servers wait for a person. The exception is what a person already reviewed: an agent's install writes what the default branch records.
- `harnesspm.lock.json` records every unit's hash, so pull requests show what changed.

## 6.1 What needs trust

| Unit | Needs trust? | Why |
| --- | --- | --- |
| Rules, docs, sub-agent definitions, skills | No | Text. The agent still asks before running commands, unless a permission allows them. |
| Keys in a sub-agent or a `SKILL.md` that run code or skip a prompt: `hooks`, `mcpServers` and `permissionMode` in a Claude Code sub-agent, `sandbox_mode` and `approval_policy` in a Codex one, `allowed-tools` and `hooks` in a skill | **Yes** | Claude Code runs a project sub-agent's hooks and MCP servers once the folder is trusted, and applies a skill's `allowed-tools` even in a folder nobody trusted. It ignores the same sub-agent keys in plugins, for security ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#skills-sub-agents-mcp-memory)). For an untrusted package, a sub-agent is written without them, and a skill is linked as a generated copy without them ([4.3](04-outputs.md#43-project-outputs)). `sync` names each key it leaves out. A replaced skill counts as the files of the package that replaced it, or of the project for `harnesspm.json`. |
| The `Skill(<name>)` allow rule that lets an unattended session run a skill | **Yes** | It removes a prompt. Written only for skills from the project, an added harness or a trusted package, by the package whose files the skill uses. |
| Scripts, hooks, MCP servers | **Yes** | They run code, some of them automatically. |
| Allow permissions | **Yes** | They remove a prompt. |
| Deny and ask permissions | No | They only restrict. |
| The telemetry handler | **Yes** | It runs a command on every machine of the team. Recorded in the lock by a person's sync ([14.5](14-telemetry.md#145-trust)). |

**Implicit harnesses.** The skills and docs of a package without a harness are text, so they need no trust either. They need the project's consent instead: an entry in `implicit` in `harnesspm.json` ([3.8](03-resolution.md#38-implicit-harnesses)). Three reasons:

1. A harness package's author chose harnesspm, and `harnesspm check` validated its skills before it was published, also those that its `skills` keeps in its root `skills/` for pnpm ([2.4](02-package-format.md#skills-that-pnpm-links-too)). The root `skills/` folder of a package without a harness was written for other tools, and both use it only after the project agrees: pnpm links nothing before `pnpm approve`, and TanStack Intent reads an allowlist in `package.json` ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/implicit-harnesses.md#how-other-tools-use-these-files)). Using such skills without consent would bring them to the agent in a project that declined them in pnpm.
2. Every skill an agent lists adds to its context on every turn ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#skills-sub-agents-mcp-memory)), and one package can ship 16.
3. `harnesspm.json` is a trust input of the reviewed state ([6.2](#62-trusting-a-package), rule 4), so a new entry shows in a pull request, like a new dependency.

Consent is not trust. An implicit harness never has scripts, hooks or MCP servers, and its skills lose the keys that widen what the agent may do, as an untrusted package's skills do, unless the project also trusts the package. An agent may add an `implicit` entry when the person asks for the package's skills or docs, as it may add an `exclude`. Only `trust` waits for a person.

## 6.2 Trusting a package

```json
{
  "trust": {
    "@cube-dev/ui-kit": true,
    "some-third-party": "pin"
  }
}
```

| Value | Meaning |
| --- | --- |
| `true` | Executable units are active, also after upgrades. The lock diff shows changes. For the team's own packages. |
| `"pin"` | Active only in the version approved in the lock. Adding the entry approves the installed version. A new version stays off until `harnesspm approve`. For packages the team does not control. |
| missing | Executable units stay off. `harnesspm sync` lists them as **pending** and does not fail. |

A person trusts a package in one of two ways. Both write the same entry, so a pull request shows it either way.

- **`harnesspm approve`, in their own terminal.** It lists each dependency whose scripts, hooks or MCP servers wait for trust, with what each tool does, and asks `Trust <package>? [y/p/N]`. `y` writes `true`, `p` writes `"pin"`, and Enter or `n` skips the package. `approve <package>` trusts one package without a question, and `--pin` makes it `"pin"`. It keeps the file's other fields, their order and its indent.
- **An edit to `harnesspm.json`**, by the person, or by their agent when the person names the package. In a Claude Code cloud session, which gives the person no terminal, this is the way ([9.1](09-cloud.md#91-the-repositorys-harness)).

Rules:

1. Trust MUST NOT pass through `extends`. Trusting UI Kit does not trust Tasty.
2. `harnesspm add` is the person's trust decision for that harness. Added harnesses need no `trust` entry.
3. `harnesspm run` checks the lock before running a script, so the rules also hold when an agent calls a script directly.
4. harnesspm MUST NOT add or widen allow rules, hooks or MCP servers when the agent's model runs it, for example through an install the model starts, unless a person already reviewed them. Agents keep the model from granting itself permissions, and harnesspm must not be a way around that.
   - Claude Code marks who runs a command: `AI_AGENT` ends in `_agent` for commands the model runs and in `_harness` for hooks and MCP servers. Setup scripts get neither. harnesspm treats `_agent`, or `CLAUDECODE=1` without `AI_AGENT`, as a model run.
   - Codex sets `CODEX_CI=1` and `CODEX_TOOL_CALL_ID` in commands the model runs, and in neither hooks nor commands a person runs. harnesspm treats either as a model run. Codex's workspace-write sandbox also keeps `.codex/` and `~/.codex` read-only for model runs ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#codex)).
   - These markers are advisory: a model can unset them. They stop accidents, such as an install the model starts, not a model that works around them.
   - A hook runs from settings a person wrote, so a hook run may add entries. When a hook run adds the repository's entries while the repository is not in its reviewed state, such as an agent's own edit from an earlier session, it records them and why in the per-machine state file ([4.7](04-outputs.md#47-files-shared-with-people)). `sync` prints them, the `sync` event names them in `granted` ([14.2](14-telemetry.md#142-events)), and `status` and `doctor` list them under "Waiting for a person", with `diff` to check the change, until the repository is in its reviewed state again or a person runs `sync` or `approve` ([13.13](13-open-questions.md#1313-the-reviewed-state-in-hook-runs)). Claude Code marks hook runs. Codex marks none, so its hook runs count as a person's.
   - A model run keeps the entries a person granted before, and never removes a deny or ask rule. Held-back entries stay pending until a person runs `harnesspm sync` or `harnesspm approve`, a setup script or a hook runs harnesspm, or the repository is in its reviewed state. Text units, skill links and other removals are written as usual. The user-level `SessionStart` hook and write access that `add` and `remove` write wait the same way ([7.5](07-added.md#75-applying-in-every-repository)).
   - **Reviewed state.** A model run writes the repository's entries as a person's run does when the repository is in its reviewed state, that is, when all of these hold. Then a teammate's merged change reaches every machine with the next install, and the agent's own edits still wait for review.
     1. The trust inputs are the same as at the merge base of `HEAD` and the remote default branch (`origin/HEAD`): `harnesspm.json`, `harnesspm.lock.json`, the project's `harness/` and `harnesspm/patches/`, and each workspace's `harness/` and `harnesspm/patches/`. An uncommitted change, a commit on the branch, or an untracked file there fails the check.
     2. The sync computes the committed lock, so every unit hash, package version and `"pin"` approval is what the review saw. An install that the lock does not record, such as `pnpm add <pkg>@next`, fails the check.
     3. It covers only the repository's layers. Added harnesses are not locked, and a person grants them with `add` (rule 2).
   - The check reads local refs only, so it costs a few git commands and no network. A stale `origin/HEAD` means an older reviewed state. Like the markers, it is advisory: a model can move a ref. It assumes that changes reach the default branch only through review.
   - Without `origin/HEAD` (`git remote set-head origin --auto` sets it), and in a Codex run, a model run holds back as before. Codex's sandbox keeps `.codex/` read-only, and Codex asks a person to review each new hook anyway.
   - A hook whose command changes only in its prefix, such as `node` with the installed CLI file in place of npx, or the test for that file ([5.2](05-executables.md#52-hooks)), runs the same script. So does a hook that gains `paths` or `if` conditions, which only skip calls. A model run writes it too, and the notice that the hooks are off, which runs no package code, with a hook it keeps.
   - A model run also keeps the telemetry handler that the lock has. A new or changed handler is held the same way ([14.5](14-telemetry.md#145-trust)).
   - `sync` lists the entries it held back, and why the repository is not in its reviewed state, such as `harnesspm.json differs from origin/main` or `the installed packages do not match harnesspm.lock.json`. So the person knows whether a review or an install is due. `status` and `doctor` list the same entries, counted the same way, with a held telemetry handler first, under "Waiting for a person". When the repository is in its reviewed state but this machine lacks entries, they say under Outputs that a sync writes them: that is not a person's step. Outside a cloud session, they name the person's step: `approve`, in their own terminal. In a Claude Code cloud session (`CLAUDE_CODE_REMOTE=true`), the person has no terminal there, so they print the line for the environment's setup script instead ([9.1](09-cloud.md#91-the-repositorys-harness)).

5. harnesspm asks a question only where nobody but a person can answer, and never waits long.
   - It asks only when stdin and stdout are a terminal, `CI` is not `true`, no Claude Code cloud session runs it (`CLAUDE_CODE_REMOTE=true`), and no agent marks the shell. Claude Code runs its model's commands without a terminal ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#settings-hooks-permissions)). Some agents give their shell one, so harnesspm also reads the variables that agents set there: `AI_AGENT`, `CLAUDECODE`, Codex's `CODEX_CI`, `CODEX_TOOL_CALL_ID`, `CODEX_THREAD_ID` and `CODEX_SANDBOX`, `GEMINI_CLI`, `CURSOR_AGENT`, `CURSOR_EXTENSION_HOST_ROLE=agent-exec`, `ANTIGRAVITY_AGENT`, `AUGMENT_AGENT` and `OPENCODE_CLIENT` ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#other-agents)). Elsewhere it asks nothing, and the line under "Waiting for a person" names the person's step.
   - Each question waits 60 seconds. Without an answer, harnesspm stops asking, keeps the answers it has and goes on, so an agent that runs it in a terminal of its own goes on too. When the input ends, it stops asking the same way. Ctrl+C stops it, exits `130` and changes nothing.
   - `approve` refuses to run where any of those markers is set, also for a person's command typed into an agent: it is the person's step, in their own terminal. Like the markers of rule 4, this is advisory: it stops accidents, not a model that unsets the markers on purpose.

## 6.3 The lock

`harnesspm.lock.json` is committed. It covers the dependency and project layers and records:

- every harness package: name, version, plugin name, tarball URL and integrity, so `harnesspm fetch` can download it without an install; for a `"pin"` package, also the approved version; for an [implicit harness](03-resolution.md#38-implicit-harnesses), `"implicit": true`. The URL and integrity come from `package-lock.json`, `pnpm-lock.yaml` or Yarn 1's `yarn.lock`. pnpm records a URL only for a package outside the registry;
- the project's own harness, and each workspace's: name, plugin name and `"project": true`, without a version. The project layer is always trusted and its unit hashes show every change, so a release that raises the project's version leaves the lock as it is. A lock with that version, as harnesspm 0.3 wrote it, still counts as up to date, and the next `sync` drops it;
- every unit: ID, kind, content hash. A docs unit's content is its `llms.txt` and its `.md` and `.mdx` pages that git does not ignore ([2.7](02-package-format.md#27-docs)), so a change to another file in its folder, such as source code next to the pages, leaves the lock as it is. A script's content is its file's text. A script that runs a [bin](01-overview.md#15-terms) has the bin's name, the path of its file in the package and its `args` as content, and for a dependency also the file's text. The project's own bin, and a workspace's, is often a build output that git ignores, so its text would change the lock at every build. Git shows the changes to the code it is built from, not to the file it runs ([5.1](05-executables.md#scripts-that-run-a-bin));
- every patch: a hash of each section it replaces or removes, so an upgrade that changes one is reported. A rule or patched section with different text across workspaces has a hash that covers each workspace's version. A dependency's patch is named by its package path, such as `@acme/ui/harness/dev.harnesspm/patches/colors.patch.md`, so its name stays the same wherever the package manager installs the package: pnpm's store folder changes with the package's version and peers. The project's own patch is named by its path from the project. A lock from harnesspm 0.22.0 or earlier, which named a dependency's patch through its install folder, still counts as up to date, and the next sync renames the patch;
- the telemetry handler that a person's sync recorded ([14.5](14-telemetry.md#145-trust)).

The lock holds no per-machine state, so every machine writes the same lock. `harnesspm status` shows which executable units are pending on this machine, and why.

People do not edit it. Added harnesses are not locked. They follow their branch or version range, and `harnesspm update` refreshes them.

## 6.4 CI

`harnesspm sync --check` and every run with `CI=true` ignore added harnesses. `--check` writes nothing and fails when:

- a committed output or the lock is out of date, including a telemetry handler that differs from `harnesspm.json`;
- a `"pin"` package has a version that nobody approved.

With `CI=true`, `sync` also leaves the committed outputs as they are. An install runs `sync` from `prepare` or `postinstall`, and if that sync rewrote them, a later `sync --check` would compare fresh files and pass while the pull request missed a sync. So in CI, `sync` writes only the per-machine outputs, such as stable package paths, docs copies and skill links, which jobs and review bots read. It says so in one line. A job that commits the result runs `sync --write`.

## 6.5 Not covered

- **A trusted package is compromised.** `true` follows new versions. The lock diff and normal dependency review are the protection. Use `"pin"` for packages the team does not control.
- **Prompt injection in text units.** Rules and skills are instructions. Review them like code.
- **Commands in an untrusted skill.** A `` !`command` `` in a `SKILL.md` runs when the skill loads, if the person's permission rules allow it. Without `allowed-tools`, a command they don't allow stops the skill, except in auto mode, where the agent's own check decides ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#skills-sub-agents-mcp-memory)).
- **An agent ignores a rule.** harnesspm delivers instructions. Hooks and deny permissions can enforce some of them.
