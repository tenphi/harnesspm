# 3. Resolution

**In short**

- Three layers, lowest to highest: **dependencies**, **project**, **added** harnesses.
- A dependency passes on the harness of other packages only through `extends`.
- A higher layer changes units below it only through `exclude`, `replace` and `patch`. Unit IDs never clash between packages, because plugin names are unique.
- A dependency without `harness/` gives its skills and docs only when `implicit` in `harnesspm.json` lists it ([3.8](#38-implicit-harnesses)).

## 3.1 Layers

| Layer | Source | Committed outputs? |
| --- | --- | --- |
| 📦 **Dependencies** | Harness packages in the project's dependencies, and what they `extends` | yes |
| 🏢 **Project** | `harnesspm.json` and the project's own `harness/` | yes |
| ➕ **Added** | Harnesses a person adds on top (see [07-added.md](07-added.md)). User scope first, then local scope, each in the order added | no |

Committed outputs MUST be computed from the dependency and project layers only. Two teammates with different added harnesses produce identical committed files.

## 3.2 Discovery

For each workspace, harnesspm starts from its `dependencies`, `devDependencies` and `optionalDependencies`:

1. Resolve each one from the workspace folder, the way Node.js does.
2. Keep it if it has a `harness/` folder, or if `implicit` in `harnesspm.json` lists it ([3.8](#38-implicit-harnesses)).
3. Follow `extends` of every kept package (see [3.3](#33-extends)). An implicit harness has no `extends`.
4. Add each package that `implicit` lists and that one of these dependencies brings, the nearest one ([3.8](#38-implicit-harnesses), rule 2).

harnesspm reads files only. It never runs code from a dependency during discovery. Every dependency with a harness is included unless the project excludes it.

## 3.3 Extends

`extends` lets a package pass on the harness of packages it builds on.

```json
"extends": ["@tenphi/tasty", "@tenphi/glaze"]
```

1. Each name MUST be resolved **from the folder of the package that declares it**, so the version is the one that package uses. When copies with different versions remain, [3.5](#35-one-package-several-versions) picks one.
2. harnesspm follows `extends` recursively and stops with an error on a cycle.
3. Only `extends` passes harness on. A library's other dependencies, including its development tools, never reach its users.
4. A package's `exclude`, `replace` and `patch` change what it passes on. A middle package can fix an upstream rule for all its users.
5. An entry may name an optional peer dependency (`optional: true` in `peerDependenciesMeta`), which harnesspm skips quietly when it is not installed; any other entry that is not installed gives a warning.

Example: an app depends only on `@cube-dev/ui-kit`, which extends Tasty and Glaze. The app gets all three, in the versions UI Kit installed.

## 3.4 Priority

Packages in the dependency layer are ordered **upstream first**: a package comes after the packages it extends. Unrelated packages are ordered by name.

| Situation | Result |
| --- | --- |
| A project entry repeats a unit ID of its own harness | The entry's unit wins. |
| `exclude` names a unit or a package | It is dropped, with everything only it extends. |
| `replace` names a rule or a skill | The new rule file, or the new skill folder, takes the unit's ID and place. A skill's new `SKILL.md` keeps the skill's `name`. Other units can't be replaced: exclude them and add one of your own. |
| `patch` names a rule | Its sections change as defined in [02-package-format.md](02-package-format.md#25-rules). |
| Two skills have the same name | The later one wins, with a warning. |
| An override names a unit that does not exist | Warning. It usually means an upstream unit was renamed. |

For one rule, harnesspm takes the original or the highest `replace`, then applies every patch from the layers above it, lowest layer first. A patch from a layer below the winning `replace` is dropped with a warning. For one skill, it takes the original or the highest `replace`. A replaced skill runs the files of the package that replaced it, so that package's trust applies to it ([6.1](06-trust.md#61-what-needs-trust)).

When an upgrade changes a section that a patch replaces or removes, `harnesspm sync` warns and names the section, because the patch may now be out of date. The lock stores a hash of each such section to detect this.

## 3.5 One package, several versions

Outputs point at one stable path per package ([04-outputs.md](04-outputs.md#42-stable-package-paths)), so harnesspm uses one version of each package in a repository:

1. A direct dependency of a workspace wins.
2. Otherwise the copy closest to a workspace in the `extends` chain wins.
3. Among equals, the highest version wins.

harnesspm warns and names the versions.

## 3.6 Monorepos

Workspaces come from the `workspaces` field of the root `package.json` or from `pnpm-workspace.yaml`.

1. Each workspace is resolved on its own dependencies, from its own folder. Backend workspaces do not get frontend rules.
2. Units that the root reaches, or that every workspace shares, are written once at the root. A rule with different text across workspaces is written in the workspaces that use it.
3. A workspace's own `harness/` belongs to that workspace. A workspace that another workspace depends on is still the project's own code, so it is in the project layer and trusted.
4. Executable units are written at the root, where both agents read them.
5. One version per package applies to the whole repository ([3.5](#35-one-package-several-versions)).
6. For a rule, a package's `patch` or `replace` applies where that package passes on the rule through `extends`. Root rules are available in every workspace, and each workspace gets its own overrides. Overrides from the root's own harness, `harnesspm.json` and added harnesses still apply across the repository within their usual scope.
7. Each agent gets one version of a skill, linked at the root. If its consumers resolve different replacements, or some resolve the original, harnesspm keeps the original and warns. `harnesspm why <skill ID>` explains which workspaces disagreed.

## 3.7 Project configuration

`harnesspm.json` is committed. Every field is optional.

```json
{
  "$schema": "https://unpkg.com/@harnesspm/cli/schema/harnesspm.schema.json",
  "exclude": ["@tenphi/glaze"],
  "patch": { "tasty:rules/lint-comments": "./harnesspm/patches/tasty-lint-comments.patch.md" },
  "trust": { "@cube-dev/ui-kit": true }
}
```

| Field | Default | Meaning |
| --- | --- | --- |
| `$schema` | — | The JSON schema, for editors. |
| `exclude` | `[]` | Packages or unit IDs to drop. |
| `replace` | `{}` | Rule or skill ID → path of a project file, or skill folder, that takes its place. |
| `patch` | `{}` | Rule ID → path of a project patch that changes some of its sections. |
| `trust` | `{}` | Which packages may run executable units. See [06-trust.md](06-trust.md). |
| `implicit` | `{}` | Dependencies without a harness → what to use of each: `"skills": true`, `"docs": "<path>"`. See [3.8](#38-implicit-harnesses). |
| `telemetry` | off | Which events to send, and the handler that gets them. See [14-telemetry.md](14-telemetry.md). |

The project's own `harness/`, if it has one, resolves like any harness package: its `extends` bring packages into the dependency layer, and its `exclude`, `replace` and `patch` apply here as they do for its users. `harnesspm.json` applies after it, for this repository only. So contributors see what users see, plus the repository's own changes.

harnesspm writes outputs for both Claude Code and Codex. Outputs for an agent a person does not use cost nothing: they are per machine and excluded from git.

## 3.8 Implicit harnesses

Many packages ship material for agents without a `harness/` folder: skills in a `skills/` folder at the package root, the folder that pnpm and TanStack Intent read, and docs in many places ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/implicit-harnesses.md)). A project uses them by listing each package in `implicit`:

```json
{
  "implicit": {
    "@tanstack/react-router": { "skills": true },
    "next": { "docs": "dist/docs" },
    "effect": { "docs": "AGENTS.md" }
  }
}
```

| Field | Meaning |
| --- | --- |
| `skills` | `true` uses every `skills/<name>/SKILL.md` at the package root, and every `skills/<group>/<name>/SKILL.md` in a group folder without a `SKILL.md` of its own. pnpm and TanStack Intent read both. |
| `docs` | A folder, or a `.md` or `.mdx` file, in the package, from its root, such as `dist/docs` or `README.md`. It is the package's docs unit, as `docs` is in a harness ([2.7](02-package-format.md#27-docs)): an `llms.txt` in the folder is the index, and `sync` copies the pages where search tools find them ([4.3](04-outputs.md#43-project-outputs), note 8). A file is its own index: the managed block points at its copy, such as `.harnesspm/docs/effect/AGENTS.md`. |

Rules:

1. **Opt-in, per package.** harnesspm reads nothing of a package without a harness unless `implicit` names it. The report of `init`, `status` and `doctor` lists the direct dependencies that are not listed and ship root skills, with the entry that uses them. In one more line it lists those that ship docs, with the folder and its number of pages: the folder of an `llms.txt` up to three folders deep, else `docs/` or `dist/docs/` with Markdown in it. A person decides: some docs folders hold other material, such as a linter's rule pages. [6.1](06-trust.md#61-what-needs-trust) says why the project decides.
2. **A direct dependency, or a package that one brings.** An entry names a package in `dependencies`, `devDependencies` or `optionalDependencies` of the project or of a workspace. It may also name a package that one of them brings through `dependencies`, `optionalDependencies` or `peerDependencies`, such as `@tanstack/router-core`, which `@tanstack/react-router` brings. harnesspm uses the nearest one, and `why` and `status` name the direct dependency that brings it. Each workspace gets the units where it depends on the package ([3.6](#36-monorepos)). A name that no dependency brings gives a warning, and `extends` never brings in an implicit harness. A listed dependency that is not installed is skipped quietly, as in [3.2](#32-discovery). A package that a dependency brings and that ships a harness gets a warning: its harness joins only as a direct dependency or through `extends`.
3. **Only skills and docs.** An implicit harness has no rules, sub-agents, scripts, hooks, MCP servers or permissions. So nothing in it is always on, and nothing runs. Its skills follow [6.1](06-trust.md#61-what-needs-trust) like any package's: the keys that widen what the agent may do are left out unless the project trusts the package.
4. **The plugin name comes from the package name**, without a leading `@`, with `/` and every character that a plugin name does not allow ([2.3](02-package-format.md#23-manifest)) replaced by `-`. So `@tanstack/react-router` is `tanstack-react-router`, its skill is `tanstack-react-router:skills/react-router`, and the docs of `next` are `next:docs`. The name must be unique like any plugin name ([2.9](02-package-format.md#29-naming-rules)). `exclude`, `replace`, `why` and `help` take these names and IDs.
5. **A harness wins.** For a package with `harness/`, its `implicit` entry is ignored with a warning. Its owner chose what the harness passes on: its root `skills/` is read only when the harness names it in `skills`, and then as the harness's own skills ([2.4](02-package-format.md#skills-that-pnpm-links-too)).
6. **The project cannot fix a dependency's files**, so problems are warnings. A skill whose `SKILL.md` has invalid frontmatter, no `description`, or a `name` other than its folder's is left out with a warning, such as a skill in a group folder named `<group>/<name>`. So is a second skill of the same name in one package. A `docs` path that is missing or leaves the package gives a warning that names the installed version: an upgrade may have moved it.
7. **A closer skill keeps its name.** Agents find a skill by its folder's name, so two skills cannot share one ([2.9](02-package-format.md#29-naming-rules)). A skill from a harness keeps its name. Between implicit harnesses, the package closer to the project keeps it: a direct dependency before a package that one brings, then the one fewer steps away, then the first by package name. The other skill is linked as `<plugin>-<name>`, such as `tanstack-table-core-table-state`, from a generated copy whose `name` matches ([4.3](04-outputs.md#43-project-outputs)). Its ID stays `tanstack-table-core:skills/table-state`. This is no warning: `why` shows the name.
8. **Skills a skill requires.** A TanStack Intent skill names the skills it builds on in `requires`, such as `router-core` or `@tanstack/table-core#table-state` ([11](11-standards.md)). When a listed skill requires a skill of a package that `implicit` does not list, `sync` warns once per package, with the entry that adds it. harnesspm adds nothing by itself: each skill adds to the agent's context.
9. **One link per skill.** pnpm links an approved package's skills by itself. Where an agent's skills folder already has a link to the same skill folder, harnesspm writes none ([4.3](04-outputs.md#43-project-outputs), note 9). The same holds for a harness that keeps its skills in its root `skills/` ([2.4](02-package-format.md#skills-that-pnpm-links-too)).

An implicit harness shows that it is one wherever a person or an agent meets it:

| Where | What it shows |
| --- | --- |
| The managed block | The package's heading ends in `(no harness)`, such as `## next (no harness)` ([4.6](04-outputs.md#46-managed-blocks)). |
| `harnesspm.lock.json` | The package has `"implicit": true`, with its version, tarball URL and integrity, so `fetch` downloads it too ([6.3](06-trust.md#63-the-lock)). |
| `why` | The owner line ends in `no harness, listed in implicit`, and `editable` names `implicit`, `exclude` and the package's own repository ([8.1](08-improving.md#81-find-the-source)). A skill linked under another name has a `linked as` line. |
| `status`, `doctor`, `help` | `(no harness)` after the package's name and version, or `(via <direct dependency>, no harness)`. |
| Telemetry | Events about its units carry `implicit: true` ([14.2](14-telemetry.md#142-events)). |
