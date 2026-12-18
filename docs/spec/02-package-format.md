# 2. Package format

**In short**

- A harness is a `harness/` folder at the package root. It is an [Agent Plugins 1.0](https://agent-plugins.org/) plugin: `plugin.json`, `skills/`, `mcp.json`.
- Everything harnesspm adds lives in the standard's extension namespace: the `dev.harnesspm` field in `plugin.json` and the folder of the same name.
- Every unit has an ID, `<plugin name>:<kind>/<name>`, used to exclude, replace or patch it.

The smallest harness is two files:

```text
harness/
├── plugin.json                          {"$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", "name": "mylib"}
└── dev.harnesspm/rules/usage.md  one rule, always on
```

The portable parts (skills and MCP servers) work in any Agent Plugins client, even without harnesspm. A harness may keep its skills in the package-root `skills/` folder instead, where pnpm links them ([2.4](#skills-that-pnpm-links-too)).

## 2.1 Location

1. A package MUST put its harness in a folder named `harness/` at the package root.
2. If `package.json` has a `files` field, it MUST include `harness`.
3. harnesspm MUST NOT run any code from a package to discover its harness. Discovery reads files only.
> pnpm 12.11 and later link package-root `skills/` folders from direct dependencies by themselves, once a person approves the package. A harness package keeps its skills in `harness/skills/`, which pnpm does not read, or in its root `skills/` folder, which both read, when `skills` in `plugin.json` names it ([2.4](#skills-that-pnpm-links-too)). A package without a harness is an [implicit harness](03-resolution.md#38-implicit-harnesses): harnesspm reads its root `skills/` folder when the project lists it. Either way, harnesspm writes no second link for a skill that pnpm linked already.

## 2.2 Layout

A package that uses every unit kind:

```text
harness/
├── plugin.json                       ← Agent Plugins manifest (required)
├── skills/                           ← Agent Skills, one folder each
│   └── uikit-review/
│       └── SKILL.md
├── mcp.json                          ← Agent Plugins MCP configuration
└── dev.harnesspm/            ← harnesspm extension folder
    ├── rules/
    │   ├── forms.md
    │   └── state-maps.md
    ├── agents/
    │   └── uikit-reviewer.md
    ├── scripts/
    │   ├── probe.mjs
    │   └── check-styles.mjs
    ├── hooks.json
    └── permissions.json
```

Every file is optional except `plugin.json`. A package that has only one rule is valid.

The extension folder name is the harnesspm namespace, `dev.harnesspm`. See [13-open-questions.md](13-open-questions.md#133-extension-namespace).

## 2.3 Manifest

`plugin.json` follows Agent Plugins 1.0. Its schema is closed, so all harnesspm fields go under `extensions["dev.harnesspm"]`.

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
  "name": "uikit",
  "description": "Rules, docs and tools for building UIs with @cube-dev/ui-kit",
  "extensions": {
    "dev.harnesspm": {
      "extends": ["@tenphi/tasty", "@tenphi/glaze"],
      "docs": "../docs/components",
      "scripts": {
        "probe": {
          "file": "./dev.harnesspm/scripts/probe.mjs",
          "description": "Capture a story's DOM and computed CSS",
          "allow": true
        },
        "check-styles": { "file": "./dev.harnesspm/scripts/check-styles.mjs" }
      },
      "exclude": ["tasty:rules/legacy-tokens"],
      "replace": { "tasty:rules/lint-comments": "./dev.harnesspm/rules/lint-comments.md" }
    }
  }
}
```

### Core fields (Agent Plugins)

| Field | Required | Notes |
| --- | --- | --- |
| `$schema` | yes | The Agent Plugins schema identifier. |
| `name` | yes | The **plugin name**. Lowercase letters, digits, `-` and `.`. harnesspm uses it as the prefix in unit IDs and script names. |
| `version` | no | If missing, harnesspm uses `version` from `package.json`. |
| `description`, `author`, `homepage`, `repository`, `license`, `keywords` | no | Metadata, as defined by Agent Plugins. |

### harnesspm extension fields

| Field | Type | Meaning |
| --- | --- | --- |
| `extends` | string[] | Packages whose harness this harness passes on. Resolved from this package's own folder. See [03-resolution.md](03-resolution.md#33-extends). |
| `exclude` | string[] | Units or whole packages to drop from what this harness passes on. |
| `replace` | object | Rule or skill ID → path of what takes that unit's place: a rule file, or a skill folder with its `SKILL.md`. See [3.4](03-resolution.md#34-priority). |
| `patch` | object | Rule ID → path of a patch that changes some of its sections. See [2.5](#25-rules). |
| `docs` | string | The folder with the package's docs. See [2.7](#27-docs). |
| `skills` | string | The folder with the harness's skills, in place of `harness/skills/`, such as `../skills`: the package-root folder that pnpm links too. See [2.4](#skills-that-pnpm-links-too). |
| `scripts` | object | Script name → script definition. See [05-executables.md](05-executables.md#51-scripts). |
| `projects` | object | Git remote → folder with units for that repository. Read only in added harnesses. See [07-added.md](07-added.md#72-example). |

Unknown fields inside the extension MUST make `harnesspm check` fail, so typos do not ship.

## 2.4 Unit kinds

| Kind | Location | Format | Activation |
| --- | --- | --- | --- |
| Rule | `<ns>/rules/*.md` | Markdown with optional frontmatter | Always on, file-scoped, or on demand. See [2.5](#25-rules). |
| Skill | `skills/<name>/SKILL.md`, or `<name>/SKILL.md` in the folder that `skills` names | [Agent Skills](https://agentskills.io/specification) | The agent loads it when relevant or when asked. |
| Sub-agent | `<ns>/agents/*.md` | Markdown: `name` and `description` frontmatter, instructions in the body. See [2.6](#26-sub-agents). | The agent starts it. |
| Doc | The folder named in `docs` | Markdown | Listed in an index. The agent reads a page when needed. |
| Script | Named in `scripts` | Any executable file in `harness/`, or the package's own [bin](01-overview.md#15-terms) | Run through `harnesspm run`. |
| Hook | `<ns>/hooks.json` | See [05-executables.md](05-executables.md#52-hooks) | The agent runs it on an event. |
| MCP server | `mcp.json` | Agent Plugins MCP configuration | The agent starts it. |
| Permission | `<ns>/permissions.json`, and `allow` on scripts | See [05-executables.md](05-executables.md#54-permissions) | The agent applies it. |

`<ns>` is the extension folder, `dev.harnesspm`. A file or folder that `replace` or `patch` names is not a unit of its own, even inside `rules/` or `skills/`.

An agent picks a skill by its `description`. Say what the skill does, then, after "Use when", the situations and the words people use when they need it. Being picked is likely, not certain. When a skill must run in a situation, also add an always-on rule that names it: "To trace UI text, use the `uikit-text-origin` skill."

### Skills that pnpm links too

pnpm 12.11 and later link the skills in the package-root `skills/` folder of each direct dependency into the agents' skills folders, once a person approves the package with `pnpm approve` ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/implicit-harnesses.md#how-other-tools-use-these-files)). A harness package whose skills should also reach projects without harnesspm keeps them there, and names the folder in `plugin.json`:

```json
"extensions": { "dev.harnesspm": { "skills": "../skills" } }
```

1. `skills` is a path from `harness/`, like `docs`. It MUST stay inside the package, and `files` in `package.json` MUST include it.
2. harnesspm reads the harness's skills only from that folder. A skill left in `harness/skills/` makes `check` fail, and `sync` leaves it out with a warning. A folder there that `replace` names is no skill, so it may stay.
3. The folder is flat: each skill is `<name>/SKILL.md` in it. pnpm also links skills in group folders, such as `skills/<group>/<name>/`, which a skill's ID can't name, so `check` fails on a folder without a `SKILL.md` that holds skills.
4. Nothing else changes. A skill's ID is `<plugin name>:skills/<name>`, and `exclude`, `replace`, `why`, the lock and trust work as for a skill in `harness/skills/`. A `replace` may name a folder there too, such as `"../skills/glaze-theme"`, so that pnpm links the replacement as well.
5. In a project with both tools, each skill gets one link: where pnpm already links the folder that a skill uses, `sync` writes none ([4.3](04-outputs.md#43-project-outputs), note 9).
6. pnpm links direct dependencies only. A package that the harness `extends` reaches a project without harnesspm only when the project depends on it directly.
7. An Agent Plugins client reads skills only from `harness/skills/`: the standard fixes where each component lives, and rejects a path that leaves the plugin's folder ([§4.1 and §6.1](https://agent-plugins.org/specification)). So these skills reach pnpm and harnesspm, not a client that reads `harness/` as a plugin. A link `harness/skills → ../skills` can't serve both, because npm leaves links out of the tarball ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/package-managers.md#what-a-package-ships)).

## 2.5 Rules

A rule is one Markdown file about one topic. Small files make overrides simple: a consumer replaces or drops a whole file, or patches a few of its sections.

```markdown
---
description: How to write state maps in Tasty styles
paths: ["**/*.tsx", "**/*.ts"]
---

# State maps

- Put every state of one property in one map.
- …
```

| Frontmatter | Activation |
| --- | --- |
| none | **Always on.** The text goes into the agent's main instructions. |
| `paths`, with or without `description` | **File-scoped.** Active when the agent works on matching files. The description, if any, is the text of the pointer line. |
| `description` only | **On demand.** Listed with its description. The agent reads it when relevant. |

`paths` are globs from the project root, as Claude Code reads them. A pattern without a leading `/` also matches at any depth, so `harness/**` also matches a dependency's `node_modules/<package>/harness/` when the agent only reads it there. Start a pattern with `/`, such as `/harness/**`, to match only at the root ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#claude-code)). Pointer lines show patterns without the `/`.

Always-on rules cost context in every session. A package SHOULD keep them short and move details into on-demand rules, docs or skills. `harnesspm check` reports the size of a package's always-on text.

The committed `AGENTS.md` block names an always-on rule in one line: its title and its `##` and `###` headings ([4.6](04-outputs.md#46-managed-blocks)). Agents read the text with `harnesspm help <package>`. So a heading SHOULD say what its section asks, such as "Never edit outputs".

A package SHOULD split a rule into small sections with `##` headings, so that others can change one section with a patch.

### Patches

A patch changes some sections of a rule and keeps the rest. It is a Markdown file:

```markdown
---
remove: ["Legacy tokens"]
---

## Disable comments

Use `oxlint-disable-next-line`. `eslint-disable` comments are ignored in this project.
```

1. A **section** is a heading and everything up to the next heading of the same or a higher level.
2. Each section in the patch **replaces** the section with the same heading text and level in the rule.
3. A section whose heading the rule does not have is **added** at the end.
4. Text before the first heading of the patch is **added** at the end of the rule.
5. `remove` in the frontmatter lists headings whose sections are **removed**.

A patch keeps the rule's ID. `harnesspm why` lists the patches applied to a unit. Patches work on rules only. Where patches come from and in which order they apply is defined in [03-resolution.md](03-resolution.md#34-priority).

## 2.6 Sub-agents

```markdown
---
name: uikit-reviewer
description: Reviews UI changes against UI Kit rules. Use for UI pull requests.
claude: { tools: "Read, Grep, Glob", model: "sonnet" }
codex: { model_reasoning_effort: "medium" }
---

Review the change like an owner. Do not edit files.
```

| Part | Claude Code | Codex |
| --- | --- | --- |
| `name`, `description` | frontmatter | `name`, `description` |
| Body | the prompt | `developer_instructions` |
| `claude:` | copied into the frontmatter | ignored |
| `codex:` | ignored | copied into the TOML file |

Only `name`, `description` and the body are portable. Agent-specific settings, such as models and tool limits, go under the agent's own key. Keys that widen what the agent may do are written only for the project, added harnesses and trusted packages ([6.1](06-trust.md#61-what-needs-trust)): `permissionMode`, `hooks` and `mcpServers` for Claude Code, which ignores the same keys in plugin sub-agents for security ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md#skills-sub-agents-mcp-memory)), and `sandbox_mode` and `approval_policy` for Codex.

## 2.7 Docs

```json
"docs": "../docs"
```

1. The path is relative to `harness/`. It MAY point outside `harness/` but MUST stay inside the package.
2. If `<dir>/llms.txt` exists, harnesspm uses it as the index. Its format is the [llms.txt](https://llmstxt.org/) convention: a Markdown list of links with short descriptions.
3. Otherwise harnesspm builds the index from every `.md` and `.mdx` page. A page's title is its frontmatter `title`, else its first heading without HTML tags, such as a README's badges, else its file name. Its frontmatter `description` follows the link. A page with invalid frontmatter is listed without it, and `sync` warns: it MUST NOT fail, because a project cannot fix a dependency's page. To leave pages out, write an `llms.txt`.
4. A dependency's index points at the files of the **installed** version, through a copy of its pages and `llms.txt` that search tools find ([4.3](04-outputs.md#43-project-outputs), note 8). Links between pages keep working when they are relative. A link to another file of the package, such as an image, does not reach the copy: other files are not copied.
5. A file that git ignores is not part of the docs: the index and the lock leave it out. Such a file, like an agent's local plan next to the pages, never reaches another clone, so counting it would make one machine's lock differ from CI's. This applies when the docs folder is in a git work tree and git does not ignore the folder itself. An installed package in `node_modules` counts whole. `check` reads the docs as the tarball has them instead ([2.10](#210-validation)), so it also checks pages built at `prepack`, which git ignores but npm packs.
6. In the project layer, a docs folder that git ignores, while it keeps the package's folder, is no docs unit for `sync`: a build writes it, so counting it would make the lock and the managed blocks depend on whether a build ran. A docs folder that does not exist is no unit either. An `exclude` that names such a unit gives no warning. `check` still reads the built pages.

## 2.8 Unit IDs

Every unit has an ID: `<plugin name>:<kind>/<name>`.

| Unit | ID |
| --- | --- |
| `harness/dev.harnesspm/rules/state-maps.md` in plugin `tasty` | `tasty:rules/state-maps` |
| `harness/skills/uikit-review/` in plugin `uikit` | `uikit:skills/uikit-review` |
| script `probe` in plugin `uikit` | `uikit:scripts/probe` |
| server `docs` in `mcp.json` of plugin `uikit` | `uikit:mcp/docs` |
| hook entry with `"id": "check-styles"` | `uikit:hooks/check-styles` |
| `harness/dev.harnesspm/agents/uikit-reviewer.md` | `uikit:agents/uikit-reviewer` |
| the docs of plugin `uikit` | `uikit:docs` |
| `permissions.json` of plugin `uikit` | `uikit:permissions` |
| `skills/uikit-review/` at the package root, in plugin `uikit`, whose `plugin.json` has `"skills": "../skills"` | `uikit:skills/uikit-review` |
| `skills/react-router/` at the root of `@tanstack/react-router`, which has no harness | `tanstack-react-router:skills/react-router` |
| the docs that `implicit` names for `next`, which has no harness | `next:docs` |

A package without a harness has no plugin name of its own. harnesspm makes one from its package name ([3.8](03-resolution.md#38-implicit-harnesses)).

`exclude` also accepts a package name, such as `@tenphi/glaze`, to drop a whole package.

Commands name scripts and MCP servers in a short form, `<plugin name>:<name>`: `harnesspm run uikit:probe`, `harnesspm mcp uikit:docs`. Agents see an MCP server as `<plugin name>-<server>`, such as `uikit-docs`.

## 2.9 Naming rules

1. Plugin names MUST be unique within one resolved graph. On a clash, harnesspm stops and names both packages. The consumer can then exclude one of them.
2. **harnesspm never renames a skill of a harness.** The Agent Skills format requires a skill's `name` to match its folder name, and agents look skills up by that name. A package without a harness made no choice of names, so its skill is linked as `<plugin>-<name>` when a closer skill has its name, from a generated copy whose `name` matches ([3.8](03-resolution.md#38-implicit-harnesses), rule 7).
3. Skill names SHOULD start with the plugin name, such as `uikit-review`, so names from different packages do not collide. `harnesspm check` warns when they do not.
4. When two layers ship a skill with the same name, the higher layer wins and harnesspm prints a warning. A skill of an implicit harness never takes a name from a harness's skill.
5. Script names MUST be unique within a plugin. Agents call them as `<plugin name>:<script>`, such as `uikit:probe`.

## 2.10 Validation

`harnesspm check` runs at `prepack` and fails when:

- `plugin.json` or `mcp.json` breaks the Agent Plugins schema;
- a skill breaks the Agent Skills format;
- a harnesspm extension field is unknown or has the wrong type;
- a script has both or neither of `file` and `bin`, its `bin` is not a command in `package.json`, or the bin's file is missing and git does not ignore it ([5.1](05-executables.md#scripts-that-run-a-bin));
- a path points outside the package, or at a file the npm tarball would not include, such as a skill outside `harness/` that `files` leaves out;
- `skills` names a folder that does not exist, `harness/skills/` still has a skill next to it, or the folder has a group folder that holds skills ([2.4](#skills-that-pnpm-links-too));
- a link in a rule, skill or doc points at a file that will not be published;
- a docs page in a generated index ([2.7](#27-docs)) has invalid frontmatter;
- a rule or skill of a [project entry](07-added.md#72-example) breaks these rules, or the entry's `plugin.json` has another `name` than the harness, which `sync` refuses too.

`check` also warns, without failing, about:

- files that look like secrets;
- skill names without the plugin name ([2.9](#29-naming-rules));
- tools without a `usage`: a script with a `description` that does not say which arguments it takes ([5.1](05-executables.md#51-scripts));
- a script's `bin` whose file does not exist yet and git ignores, such as a build output in a source checkout ([5.1](05-executables.md#scripts-that-run-a-bin)).

`check` reads each entry folder once, also when several remotes map to it, and prints its always-on size next to the harness's: in its repository, the entry's always-on rules add to the harness's.

`check` judges a package by what its tarball would hold. It reads `files` in `package.json` as npm does: a listed path, a folder and what is in it, or a glob with `*`, `**` and `?`, less the `!` entries, plus the files npm always packs (`package.json`, the README, the license, `main` and `bin`). The docs pages are the docs folder's files that `files` packs, git-ignored or not, and a link in a `.md` or `.mdx` file must lead to a file that ships. `check` never runs npm for this: `npm pack --dry-run` runs the package's `prepare` script even with `--ignore-scripts` ([research](https://github.com/tenphi/harnesspm/blob/main/docs/research/package-managers.md#what-a-package-ships)). Without `files`, or with a pattern it does not read, such as braces, `check` reads the files on disk, without the docs files git ignores.

A link in a code sample is text, so `check` skips it. Code samples are fenced code blocks and code spans, as [CommonMark](https://spec.commonmark.org/) reads them. A fence may be indented, as in a list item. A fence that is never closed runs to the end of the page. A link in an indented code block still counts: put a sample link in a fence.
