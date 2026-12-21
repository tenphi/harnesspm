# 7. Added harnesses

**In short**

- An **added harness** is an ordinary harness that a person adds on their machine, on top of the repository's. It is never committed.
- Add any number, in order: for example, your team's shared harness, then your own. A later one wins on a skill name.
- **User scope** applies a harness in every repository on the machine, including its entries for single repositories. **Local scope** applies it in one repository.
- Each session starts with the harness's newest commits: the hook that `add` installs runs `update` ([7.5](#75-applying-in-every-repository)). A repository that arrives later in the session, such as one the agent clones, gets its project entry from `npx -y @harnesspm/cli -C <clone> sync` ([7.7](#77-repositories-that-arrive-during-a-session)).
- Agents can improve an added harness, as described in [08-improving.md](08-improving.md).

## 7.1 What goes in it

An added harness holds what should not live in every project repository:

| Content | Unit kind | Example |
| --- | --- | --- |
| How a team or a person works | Always-on rule | Commit style, review habits, preferred tools |
| Context the agent reads when needed | Docs (notes) | Which repositories exist and how they relate, environments, people to ask |
| Repeated workflows | Skills | Releasing a package, preparing a weekly update |
| Tools | Scripts, hooks, MCP servers | A script that opens a local preview of linked repositories |
| Changes for one repository | Project entry | A local staging address, a replaced team rule |

A team's harness and a person's own harness use the same format and the same commands. Only their owners differ, and each owner's rules decide how its changes are saved ([08-improving.md](08-improving.md#83-the-owner-decides-how-to-save)). To give a harness to everyone who works on a repository, make it a dependency instead (S6).

A person's own added harness is the "memory" they keep across projects and machines. Notes that an agent saves by itself, such as Claude Code auto memory, stay with the agent and are not part of harnesspm.

## 7.2 Example

```text
alex-harness/                    a git repository, on any host
├── AGENTS.md                      how to change this repository, including how to save changes
└── harness/
    ├── plugin.json
    ├── dev.harnesspm/rules/
    │   └── workflow.md            always on
    ├── notes/                     read on demand
    │   ├── llms.txt               index of the notes
    │   └── projects.md            repositories and how they relate
    ├── skills/
    │   └── alex-release/SKILL.md
    └── projects/
        └── cube-ui-kit/           same layout as harness/; plugin.json is optional
            └── dev.harnesspm/rules/local-setup.md
```

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "alex",
  "extensions": {
    "dev.harnesspm": {
      "docs": "./notes",
      "projects": {
        "github.com/cube-js/cube-ui-kit": "./projects/cube-ui-kit"
      }
    }
  }
}
```

A project entry is matched by the repository's `origin` remote, written as `<host>/<path>` without `.git`, for SSH and HTTPS URLs alike. So it also works in a fresh clone in a cloud session.

Only `origin` counts. A clone of a fork has the fork as `origin`, so map both remotes to the same folder:

```json
"projects": {
  "github.com/cube-js/cube-ui-kit": "./projects/cube-ui-kit",
  "github.com/alex/cube-ui-kit": "./projects/cube-ui-kit"
}
```

Units in an entry belong to the added harness, so their IDs start with its plugin name. An entry's unit wins over one with the same ID in the rest of the harness. The entry's optional `plugin.json` uses the same name and may hold `exclude`, `replace` and `patch` for the repository's units.

A complete harness to copy is [myness-example](https://github.com/tenphi/myness-example). It has the parts above, a skill, a script that keeps skills' data on a `state` branch of the same repository, and CI that runs `harnesspm check`.

## 7.3 Sources

| Source | Example | Editable | Where it lives |
| --- | --- | --- | --- |
| Git repository | `github:alex/harness`, `git:https://git.example.com/team/harness.git` | yes | A working copy in `~/.harnesspm/harnesses/<name>/` |
| Folder | `~/dev/alex-harness` | yes | In place |
| npm package | `npm:@alex/harness` | no | A cache in `~/.harnesspm/cache/` |

Git sources work with any host. npm and git sources never touch the project's `package.json` or lockfile.

## 7.4 Scopes and order

| Scope | How to add | Recorded in | Outputs |
| --- | --- | --- | --- |
| **User** | `npx -y @harnesspm/cli add <source>` | `~/.harnesspm/config.json` | User-level folders, see [04-outputs.md](04-outputs.md#44-outputs-of-added-harnesses-user-scope) |
| **Local** | `npx -y @harnesspm/cli add <source> --local` | `harnesspm.local.json` in the repository, excluded from git | Project outputs, see [04-outputs.md](04-outputs.md#43-project-outputs) |

Both files have one field:

```json
{ "harnesses": ["github:cube-js/frontend-harness", "github:alex/harness"] }
```

`add` appends, so harnesses apply in the order they were added: user scope first, then local scope. A project entry comes right after its harness. `harnesspm new --to <plugin>` names the harness to write into.

## 7.5 Applying in every repository

`harnesspm add` also installs one user-level `SessionStart` hook for each agent. The hook runs `npx -y @harnesspm/cli update` at the start of every session: it fetches the newest commits or version of each added harness, then syncs. In a repository that does not use harnesspm, or whose dependencies are not installed yet, `sync` writes only the per-machine outputs of added harnesses, including their project entries, and changes only git-excluded files.

- **Fetching never blocks a session.** Nobody can answer a prompt in a hook, so git never asks for credentials there, and a fetch that takes over 30 seconds is stopped. A fetch that fails prints a warning, and the session starts with what is on the machine.
- **Local work stays.** A working copy with uncommitted changes or unpushed commits is not fetched ([8.7](08-improving.md#87-shared-working-copies)), so an improvement in progress is never overwritten.
- **New commits apply, executables included.** Claude Code runs the hook with `AI_AGENT=…_harness`, so this run may write hooks and permissions ([06-trust.md](06-trust.md#62-trusting-a-package), rule 4). Adding a harness trusts its future commits, as `"trust": true` trusts a team's own package after upgrades. A push to the harness's remote reaches the machine at the next session start. For a harness whose pushes you do not control, add an npm source with a fixed version, such as `npm:@acme/harness@1.2.0`, or pass `--no-hook` and run `update` yourself ([13.13](13-open-questions.md#1313-the-reviewed-state-in-hook-runs)).
- **Several repositories.** A session that starts above several repositories, such as a cloud session with more than one, runs the hook in that folder. It applies each repository's entry there, as a sync in it would ([4.10](04-outputs.md#410-sessions-that-start-in-a-parent-folder)). Such a session reads the entries' rules and skills, not their hooks and permissions.
- **Only at the start.** The hook runs once, when the session starts or resumes. A repository that arrives later needs a sync of its own ([7.7](#77-repositories-that-arrive-during-a-session)).
- **Older hooks.** harnesspm 0.14 and earlier installed a hook that ran `sync`, and 0.16 and earlier named the package `@tenphi/harnesspm` ([10.1](10-cli.md#moving-from-tenphiharnesspm)). The next `sync` or `update` by a person or a hook turns it into today's hook, in place. A hook under the earlier name runs the earlier package, which cannot do this, so a person runs `npx -y @harnesspm/cli update` once on each machine. A run of the agent's model leaves it, because the new command also fetches.
- Claude Code uses what the hook writes in the same session: a `CLAUDE.local.md` and a `.claude/settings.local.json` written by a `SessionStart` hook were both read in cloud sessions.
- Codex asks the person to review a new hook once, in `/hooks`.
- `--no-hook` skips the hook. Project entries then apply only where `harnesspm sync` runs, and new commits only when you run `update`.
- `harnesspm remove` keeps the hook as it is, so a hook declined with `--no-hook` stays away. It takes the hook away with the last harness with user scope.
- **When the agent's model runs `add` or `remove`**, the hook and write access ([8.5](08-improving.md#85-access)) wait for a person ([06-trust.md](06-trust.md#62-trusting-a-package), rule 4). harnesspm records them in `~/.harnesspm/state.json`, with whether the hook is wanted. `sync`, `status` and `doctor` list what they add under "Waiting for a person", with the other entries that an agent cannot grant and the person's step, `approve`. A person's `sync` or `approve`, a setup script or a hook run writes them, as the person's own `add` or `remove` would.

## 7.6 Keeping the project clean

1. Added units are never written into tracked files. Per-machine files are excluded through `.git/info/exclude`. `harnesspm doctor` shows whether a repository is ready for a harness of your own, and finds a per-machine file that a commit could include ([10.5](10-cli.md#105-the-report)).
2. CI ignores added harnesses. With `CI=true`, `sync` writes only per-machine outputs ([06-trust.md](06-trust.md#64-ci)).
3. `harnesspm status` lists every change that an added harness makes to the repository's units, so it stays visible.
4. In a cloud environment shared by several people, add harnesses in your own environment. See [09-cloud.md](09-cloud.md).

## 7.7 Repositories that arrive during a session

A repository often arrives after the session started: the agent clones one, or a person attaches one to a running Claude Code cloud session. The hook applied the added harnesses when the session started ([7.5](#75-applying-in-every-repository)), so the new clone has none of their per-machine outputs yet.

Only the project entries are missing. The harness's own rules, skills and tools are user-level ([4.4](04-outputs.md#44-outputs-of-added-harnesses-user-scope)) and reach every repository on the machine at once. So a harness without entries needs nothing. A harness with local scope belongs to one repository, so it never reaches a new clone.

### What to run

```bash
npx -y @harnesspm/cli -C <clone> sync
```

1. **Sync right after the clone**, before the agent works there. With `-C`, the command works wherever the clone is. In a repository that does not use harnesspm, or whose dependencies are not installed yet, it writes only the per-machine outputs of added harnesses ([10.1](10-cli.md#101-projects)). In a parent folder, `sync` there does the same for every git repository right below it, at once ([4.10](04-outputs.md#410-sessions-that-start-in-a-parent-folder)).
2. **The agent's run writes rules and skills.** The entry's hooks, MCP servers and allow rules stay pending, because an agent cannot grant itself permissions ([06-trust.md](06-trust.md#62-trusting-a-package), rule 4). In a cloud session, the environment's setup script grants them for later sessions ([9.2](09-cloud.md#92-adding-harnesses)).
3. **Read the clone's `CLAUDE.local.md`** before changing files there. It holds the entry's rules in full ([4.6](04-outputs.md#46-managed-blocks)), so any agent can read them as a file, whatever reaches the session by itself ([below](#what-the-running-session-sees)).

When the agent runs `add` itself, for a harness with entries, `add` prints steps 1 and 3. So an agent that loads a harness during a session learns them when it needs them.

### Where the clone is

Where the clone lives decides which sync reaches it, and whether the hook keeps it current in later sessions.

| Where the clone is | Example | A sync that reaches it | Kept current in later sessions |
| --- | --- | --- | --- |
| Right below a parent folder | `/home/user/app` in a cloud session with several repositories; `~/work/app` | `sync` in the parent folder, or `-C <clone> sync` | ✅ In sessions that start in the parent folder or in the clone |
| Beside the repository the session started in | A session in `~/work/api` clones `~/work/app` | `-C ../app sync`, or `sync` in `~/work` | ✅ In sessions that start in `~/work` or in the clone. A session in `~/work/api` leaves it as it is. |
| Inside another git repository, such as a folder that your own harness's repository ignores | `~/dev/my-harness/repos/app` | Only `-C <clone> sync` | ⚠️ Only in sessions that start in the clone. A session in the outer repository syncs that repository alone ([13.15](13-open-questions.md#1315-clones-inside-a-git-repository)). |
| Two or more levels below the start folder | `~/work/acme/app`, from a session in `~/work` | Only `-C <clone> sync` | ⚠️ Only in sessions that start in the clone or in `~/work/acme` |
| Right in the home folder | `~/app` | Only `-C <clone> sync` | ⚠️ Only in sessions that start in the clone. The home folder is never a parent folder ([4.10](04-outputs.md#410-sessions-that-start-in-a-parent-folder), rule 6). |
| In a Claude Code session's scratchpad | `…/scratchpad/app` | Only `-C <clone> sync` | ❌ A scratchpad belongs to one session. Claude Code also loads no `CLAUDE.md`, `CLAUDE.local.md` or `AGENTS.md` from it, so even in that session the agent gets the clone's rules only by reading them, as step 3 says ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#outside-the-start-folder)). |

- **A clone is a project of its own.** harnesspm looks for `harnesspm.json` from the folder up to the root of its git repository, and no further ([10.1](10-cli.md#101-projects)). So a sync in a clone inside another project applies the clone's own entry, never the outer project's harness.
- **Outputs stay on disk.** A clone that no hook reaches keeps the outputs of its last sync. Rule text is copied into `CLAUDE.local.md` ([4.6](04-outputs.md#46-managed-blocks)), so it stays as it was when the harness changes, until the next sync there. Skills are links into the working copy, so they change with it.
- **The recommended layout** keeps clones side by side in a parent folder, not inside another repository, not in the home folder and not in a session's scratchpad: for example `~/work/app`, `~/work/api`, and your own harness as `~/work/my-harness`. Start sessions in that folder or in one clone, and the hook keeps every clone current. A cloud session with several repositories already has this layout in `/home/user`.

### What the running session sees

| Output of the entry | Claude Code | Codex |
| --- | --- | --- |
| Rules, in the clone's `CLAUDE.local.md` | Loads at the first Read or Edit of a file in the clone, not at a shell command, when the clone is inside the folder the session started in. It loads even when it appears after the agent's first Read there. A clone outside the start folder, such as one beside a one-repository session, loads nothing by itself ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#outside-the-start-folder)). A repository attached to a cloud session is registered with it and loads too ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#cloud-sessions)). | Reads instructions from its project root down to the folder it started in ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#instructions-1)), so only in a session that starts in the clone. |
| Skills, linked in the clone's `.claude/skills/` and `.agents/skills/` | Found at the first Read or Edit of a file in a clone inside the start folder ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#outside-the-start-folder)) | Reads `.agents/skills` from the start folder up to the repository root ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#skills-plugins-memory)), so only in a session that starts in the clone |
| Hooks, permissions, MCP servers | Only in a session that starts in the clone ([4.10](04-outputs.md#410-sessions-that-start-in-a-parent-folder)) | The same |

So step 3 above is the one that always works: the agent reads `CLAUDE.local.md` itself.

### When the harness changes during the session

The agent may improve the harness in the session ([08-improving.md](08-improving.md)), or pull its new commits. Then run `sync` again, as `new` prints: in the folder the session started in, which rewrites the user-level outputs and the entries it reaches, and with `-C` in each clone that this sync does not reach. `update` does the same after it fetches. A clone's `CLAUDE.local.md` that had loaded reaches the session again at the next tool call, with its new text. The start folder's own does not until the session resumes, so the agent reads it again when it needs the new text ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#outside-the-start-folder)).

### When the harness itself arrives during the session

A cloud session without the setup script gets the harness from the agent. It attaches the harness's repository, clones it, and runs `npx -y @harnesspm/cli add <its folder>` in the folder the session started in ([9.2](09-cloud.md#92-adding-harnesses)). From a parent folder, that one command applies the entries in every repository right below it. The steps above then apply to each repository that arrives later.
