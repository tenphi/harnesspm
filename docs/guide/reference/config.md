---
description: Choose settings for your team, one checkout or every repository on your machine.
hero: {}
---

# Configuration

> **In short**
>
> - Commit `harnesspm.json` to share settings. Every field is optional.
> - Keep `harnesspm.local.json` and `~/.harnesspm/config.json` local.
> - Run `npx -y @harnesspm/cli sync` after changing a setting.

## `harnesspm.json`

`init` creates this file at the project root. Add only the fields you need. This example shows how an app can adapt package rules, allow specific tools and collect events locally.

```json
{
  "$schema": "https://unpkg.com/@harnesspm/cli/schema/harnesspm.schema.json",
  "exclude": ["acme-colors:skills/acme-colors-theme", "acme-styles:hooks/check-edit"],
  "replace": { "acme-styles:rules/usage": "./harnesspm/styles-usage.md" },
  "patch": { "acme-colors:rules/usage": "./harnesspm/patches/acme-colors-usage.patch.md" },
  "trust": { "@acme/ui": true, "@acme/colors": "pin" },
  "implicit": { "@acme/router": { "skills": true }, "@acme/charts": { "docs": "dist/docs" } },
  "telemetry": { "events": "all", "send": { "file": ".harnesspm/events.jsonl" } }
}
```

| Field | Type and default | What it controls |
| --- | --- | --- |
| `$schema` | String, optional | Enable editor hints and validation. |
| `exclude` | Array, `[]` | Drop unit IDs or whole packages and anything only they extend. |
| `replace` | Object, `{}` | Map a rule or skill ID to a file or skill folder in this project. |
| `patch` | Object, `{}` | Map a rule ID to a [patch file](../change-upstream.md#patch-a-few-sections-of-a-rule). |
| `trust` | Object, `{}` | Map a package name to `true` or `"pin"`. [Review what each choice enables](../trust.md#trust-a-package). |
| `implicit` | Object, `{}` | [Use skills or docs](#implicit) from a dependency without a harness. |
| `telemetry` | Object, off | Choose [events and a handler](#telemetry). |

Paths are relative to the project root. Unknown fields give a warning. The schema ships with the package, at [`schema/harnesspm.schema.json`](https://unpkg.com/@harnesspm/cli/schema/harnesspm.schema.json).

### `implicit`

| Field | What to set |
| --- | --- |
| `skills` | Set to `true` to link skills from `skills/<name>/SKILL.md` and `skills/<group>/<name>/SKILL.md`. Defaults to `false`. |
| `docs` | Optional path to a folder such as `dist/docs` or a single Markdown or MDX file such as `README.md`. |

A key is a direct dependency, or a package that one brings, such as `@acme/router-core`. A package with a harness ignores its entry. See [Packages without a harness](../use.md#packages-without-a-harness).

### `telemetry`

| Field | What to set |
| --- | --- |
| `events` | Defaults to `"all"`. To limit collection, pass an array of [event names](../telemetry.md#events). |
| `send` | Required. A command string receives JSON on stdin. `{ "file": "<path>" }` appends one JSON line per event. |

The handler is active only after a person's `sync` or `approve` recorded it in the lock. See [Telemetry](../telemetry.md).

### The project's own harness

A project can also have its own `harness/` folder. It resolves like any harness package: its `extends` brings packages in, and its `exclude`, `replace` and `patch` apply for the project and for its users. `harnesspm.json` applies after it, for this repository only.

## `harnesspm.local.json`

Per repository, excluded from git, never committed.

```json
{
  "harnesses": ["github:alex/harness"],
  "telemetry": false
}
```

| Field | Meaning |
| --- | --- |
| `harnesses` | Harnesses added with `harnesspm add --local`, in order. |
| `telemetry` | `false` stops every event on this machine for this repository. |

## `~/.harnesspm/config.json`

Per machine, for every repository. Same fields:

| Field | Meaning |
| --- | --- |
| `harnesses` | Harnesses added with user scope, in order. |
| `telemetry` | `false` stops every event in every repository on this machine. |

`add` and `remove` write `harnesses` for you.

## Files harnesspm writes

Review the `To commit` line from `init`. It lists only files that Git sees as new or changed.

| Commit these files | What to edit |
| --- | --- |
| `harnesspm.json` | Set your project preferences here. |
| `harnesspm.lock.json` | Let `sync` record package versions, integrity data and unit hashes. |
| `AGENTS.md` | Write project instructions outside the generated block. `sync` maintains the commands, rules, docs and tool entries inside it. |
| `CLAUDE.md` | Keep the `@AGENTS.md` import. Edit the rest freely. [Nested folders](../monorepos.md#where-outputs-go) can have their own pair of files. |
| `package.json` and your package manager’s lockfile | Keep the CLI dev dependency and the install script added by `init`. |
| `.gitignore` | Keep `/.harnesspm/` so formatters skip the local docs. |

**Keep local outputs out of Git.** These include generated settings and links under `.claude/`, `.codex/` and `.agents/skills/`, plus `CLAUDE.local.md`, `node_modules/.harnesspm/`, `.harnesspm/docs/` and `.rgignore`. Run `npx -y @harnesspm/cli doctor` to check that Git ignores the generated files.

The specification's [Outputs chapter](https://github.com/tenphi/harnesspm/blob/main/docs/spec/04-outputs.md) lists every file.
