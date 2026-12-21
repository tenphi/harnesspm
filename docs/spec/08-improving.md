# 8. Improving a harness

**In short**

- Every unit has an **owner**: a dependency, the project, or an added harness.
- `harnesspm why <ID>` tells the agent where the source is and whether it can edit it.
- The owner's own `AGENTS.md` and `CONTRIBUTING.md` decide how a change is saved. Without them, the default is a branch and a pull request.
- harnesspm finds sources and grants write access. It does not push or talk to git hosts. The agent does that with its own tools.

## 8.1 Find the source

```text
$ npx -y @harnesspm/cli why tasty:rules/state-maps
owner       dependency @tenphi/tasty 3.17.1 (via @cube-dev/ui-kit)
source      node_modules/.harnesspm/pkgs/@tenphi/tasty/harness/dev.harnesspm/rules/state-maps.md
repository  https://github.com/tenphi/tasty
editable    no. Add a `patch`, `replace` or `exclude` in harnesspm.json, or propose the change upstream.

$ npx -y @harnesspm/cli why alex:rules/workflow
owner       added github:alex/harness (user scope)
source      ~/.harnesspm/harnesses/alex/harness/dev.harnesspm/rules/workflow.md
rules       ~/.harnesspm/harnesses/alex/AGENTS.md
editable    yes
```

A unit of an [implicit harness](03-resolution.md#38-implicit-harnesses) comes from a package that has no harness of its own:

```text
$ npx -y @harnesspm/cli why tanstack-react-router:skills/react-router
owner       dependency @tanstack/react-router 1.171.0, no harness, listed in implicit
source      node_modules/.harnesspm/pkgs/@tanstack/react-router/skills/react-router/SKILL.md
repository  git+https://github.com/TanStack/router.git
editable    no. Add a `replace` or `exclude` in harnesspm.json, remove the package from `implicit`, or propose the change upstream, where the package could also ship a harness.
```

An agent also sees the IDs of a project entry's units, in `CLAUDE.local.md` of the repository the entry is for. Where that entry does not apply, such as in another repository or in a folder above the clones, `why` still finds such a unit: it searches the entries of the harnesses added with user scope. The owner line then names the remotes the entry is for, such as `(user scope, entry for github.com/cube-js/cube-ui-kit)`.

## 8.2 Three owners

| Owner | Where the source is | How the agent changes it |
| --- | --- | --- |
| 📦 Dependency | `node_modules`, read-only | Now: a `patch` for a small change, or a `replace` or `exclude`, in the project (for the team) or in an added harness (for its owner). Later: a proposal to the package's `repository`. An implicit harness has no rules to patch: `replace` or `exclude` its skills, or change its entry in `implicit`. |
| 🏢 Project | The project repository | Edit the file, like any other change in that repository. |
| ➕ Added harness | Its working copy or folder | Edit the file there. |

To create a new unit instead of changing one, use `npx -y @harnesspm/cli new <kind> <name>`: without a flag for the project harness, `--to <plugin>` for an added harness, and `--to <plugin> --entry` for its entry for this repository.

## 8.3 The owner decides how to save

A harness is a repository, or lives in one. That repository's root `AGENTS.md` and `CONTRIBUTING.md` are its rules for changes. These are existing conventions, so harnesspm adds no setting for them.

Before changing a source, the agent reads those files in the source repository and follows them. They can say anything that fits the owner, for example:

- "Commit and push to `main`."
- "Open a merge request on our GitLab and assign me."
- "Leave the change uncommitted. I review it myself."

## 8.4 Default when the owner says nothing

1. Show the person the change and the reason, and ask before going on.
2. Create a branch from the default branch, named `harnesspm/<topic>`.
3. Commit with a message that says what changed and why.
4. Push the branch and open a pull request or merge request with the tools the agent has, such as the GitHub CLI or an MCP server for the host.
5. If a step is not possible, stop there and tell the person what is done and what is left: the branch, the commit, or the diff itself.

The agent never pushes to the default branch unless the owner's rules allow it.

For a dependency, the proposal goes to the package's `repository`, following that repository's rules. It is usually an issue or a pull request that the person reviews first.

## 8.5 Access

| Owner | Write access |
| --- | --- |
| Dependency | Never. `node_modules` is not a source. |
| Project | As for any file in the project. |
| Added harness | harnesspm adds the working copy to the agent's writable folders: `permissions.additionalDirectories` for Claude Code, `sandbox_workspace_write.writable_roots` for Codex. |

For Codex, harnesspm writes a `[sandbox_workspace_write]` table with `writable_roots` in its managed block at the end of `~/.codex/config.toml` ([4.4](04-outputs.md#44-outputs-of-added-harnesses-user-scope)). The rest of the file is the person's, and two cases leave the sandbox to them:

- **It has its own `sandbox_workspace_write` table.** TOML allows a table only once, so a second one would make the file invalid.
- **It uses permission profiles (`default_permissions`).** Codex says not to combine them with `[sandbox_workspace_write]` ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#configuration-hooks-rules-mcp)).

Then harnesspm adds nothing there. `status`, `doctor` and a person's `sync` name the folders and where they go: `writable_roots` in the person's table, or `"<folder>" = "write"` in their profile's `filesystem` table. The warning goes once the file names each folder. Like the hook, write access waits for a person when the agent's model runs `add` ([7.5](07-added.md#75-applying-in-every-repository)), and a model run never adds a folder to `writable_roots`.

## 8.6 Checks before saving

1. Run `npx -y @harnesspm/cli check <harness folder>`. It validates the harness and warns about files that look like secrets.
2. Never copy private data from the current project into an added harness without the person's agreement.

## 8.7 Shared working copies

Several projects and sessions on one machine use the same working copy of an added harness. `harnesspm update` never changes a working copy that has uncommitted changes or unpushed commits. It reports them instead.

## 8.8 What harnesspm ships for this

harnesspm's own harness has the skill `harnesspm-improve`, which walks the agent through 8.1 to 8.6. See [12-dogfooding.md](12-dogfooding.md).
