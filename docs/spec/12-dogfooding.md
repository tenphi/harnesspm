# 12. Dogfooding

**In short**

- This repository consumes its own harness and publishes it with the npm package.
- Every project that installs harnesspm gets three skills that match the three flows: `harnesspm-export`, `harnesspm-import` and `harnesspm-improve`.
- A format change in the spec MUST update these files in the same change.

## 12.1 What this repository has

| File | Role |
| --- | --- |
| [`AGENTS.md`](https://github.com/tenphi/harnesspm/blob/main/AGENTS.md) | How to work on this repository, including how to save changes. The harnesspm block that `npm run sync` writes comes right after the title, where agents that read only the top of the file see it. |
| [`CLAUDE.md`](https://github.com/tenphi/harnesspm/blob/main/CLAUDE.md) | Imports `AGENTS.md` for Claude Code. |
| [`harnesspm.json`](https://github.com/tenphi/harnesspm/blob/main/harnesspm.json) | This repository's project configuration: a patch of Cookbook's usage rule, and the README of `yaml`, the YAML library that `src/` uses, as docs of an [implicit harness](03-resolution.md#38-implicit-harnesses). |
| [`harness/`](https://github.com/tenphi/harnesspm/tree/main/harness) | The harness that ships to everyone who installs `@harnesspm/cli`. Part of the project layer here, the dependency layer for users. |

harnesspm runs on these files: `npm run sync` writes the block and `harnesspm.lock.json`, and `npm run check` validates them. A change to the format MUST keep them working, or change them and this chapter together.

## 12.2 What harnesspm's harness gives its users

| Unit | Kind | Purpose |
| --- | --- | --- |
| `harnesspm:rules/generated-files` | Always-on rule | Outputs are generated. To change one, find its source with `harnesspm why`. |
| `harnesspm:rules/harnesspm-config` | File-scoped rule | How to change `harnesspm.json`, `harnesspm.local.json` and harness files safely. |
| `harnesspm-export` | Skill | Share a harness from a package: units, IDs, `extends`, checks, publishing. |
| `harnesspm-import` | Skill | Set up harnesspm in a project, trust packages, add a harness on top. |
| `harnesspm-improve` | Skill | Change any harness: find the owner, edit the source, save under the owner's rules. |
| Docs index | Docs | This specification, at the installed version. |

It is also a small reference example for package authors.

## 12.3 Publishing

```json
{
  "name": "@harnesspm/cli",
  "files": ["dist", "schema", "harness", "docs/spec", "CHANGELOG.md"],
  "scripts": { "prepack": "npm run build && node dist/cli.js check" }
}
```

`prepack` builds the CLI and runs its `check` against the package itself, so a broken harness cannot be published.

## 12.4 Checks

| Check | When |
| --- | --- |
| `harnesspm check` | Every pull request and `prepack` |
| `harnesspm sync --check` | Every pull request |
| `harnesspm sync` on fixture projects, checked for Claude Code and Codex outputs | Every pull request |
