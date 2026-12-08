# Agent material in packages without a harness

**In short**

- Root `skills/<name>/SKILL.md` is a real convention: 16 of 640 popular packages ship it, most of them through TanStack Intent, some in group folders. pnpm and TanStack Intent both use these skills only after the project agrees. TanStack's skills require skills of the packages below them, and their names clash.
- `llms.txt` is not a package convention. 1 of 640 popular packages ships one, Next.js, in `dist/docs/`, and no package ships one at its root. It is a website convention.
- `docs/` folders are common and mixed: real user docs (AI SDK, MUI, Turborepo), rule docs (an ESLint plugin, 295 pages) and one-page stubs. A project has to choose them.
- A package's own `AGENTS.md` is mixed too: 7 of 10 speak to users' agents, 3 to contributors. Nothing in the file says which.

Checked on 8 December 2026. harnesspm's design for this is in [spec 3.8](../spec/03-resolution.md#38-implicit-harnesses).

## Method

1. **Two real projects.** [tenphi.me](https://github.com/tenphi/tenphi.me) (pnpm, 30 direct dependencies, 541 packages installed) and [cube-ui-kit](https://github.com/cube-js/cube-ui-kit) (pnpm, 102 direct dependencies, 1124 packages installed), installed with `pnpm install --frozen-lockfile --ignore-scripts`. Each installed package was checked for `harness/plugin.json`, `llms.txt` or `llms-full.txt` up to three folders deep, `skills/<name>/SKILL.md`, a `docs/` folder with Markdown, `AGENTS.md` and `CLAUDE.md`. Any `SKILL.md`, `AGENTS.md` and `CLAUDE.md` deeper in the tree was listed too.
2. **Popular packages.** The latest version of 151 hand-picked packages (frameworks, data, AI, UI, tooling), then 489 more from the npm registry search, by popularity, for the keywords react, typescript, framework, database, ui, cli, testing, ai, server and css. The file list of each came from jsDelivr (`data.jsdelivr.com/v1/packages/npm/<name>@<version>?structure=flat`), without a download or an install. [probes/implicit-survey.mjs](probes/implicit-survey.mjs) repeats it.

Results by convention follow. A package that already has `harness/` is listed apart: harnesspm reads its harness already.

## Root `skills/` folders

| Where | Packages |
| --- | --- |
| tenphi.me, direct dependencies | none |
| cube-ui-kit, direct dependencies | none |
| Both projects, whole tree | `get-tsconfig` 5.0.0-beta.4 (through `astro` 6.4.8) and 5.0.0-beta.6 (through `rolldown-plugin-dts` 0.28.8), one skill: `get-tsconfig` |
| 151 hand-picked packages | 15: `@tanstack/react-router` 1.171.0, `@tanstack/router-core` 1.172.0, `@tanstack/react-start` 1.170.1, `@tanstack/react-table` 9.3.1, `@tanstack/db` 1.0.0-rc.1.7, `@tanstack/ai` 1.12.0, `arktype` 3.0.5, `prisma` 8.0.0-rc.41, `@trpc/server` 11.36.8 (16 skills), `@trpc/client` 11.36.8, `@apollo/client` 4.3.9, `ai` 7.1.1, `@mastra/core` 1.87.0, `tsdown` 0.23.9, `solid-js` 2.0.5 |
| 489 popular packages | 1: `@tanstack/table-core` 9.3.1 |

- Eight of them carry the `tanstack-intent` keyword. TanStack Intent nests sub-skills, such as `skills/router-core/auth-and-guards/SKILL.md` below `skills/router-core/SKILL.md`. The top skill points at them, and they come along when its folder is linked.
- TanStack Intent also groups skills in folders without a `SKILL.md` of their own, with valid names: `@tanstack/react-router` 1.171.0 has `skills/compositions/router-query` and `skills/lifecycle/migrate-from-react-router`, and `@tanstack/react-start` 1.170.1 has `skills/lifecycle/migrate-from-nextjs`. An earlier version of this note said that only Redux Toolkit uses such folders.
- Every skill in the 16 packages, 42 in all, has a description and a `name` that matches its folder.
- TanStack Intent skills name the skills they build on in `requires`, a field Agent Skills does not have: `router-core`, a sub-skill as `router-core/data-loading`, or another package's skill as `@tanstack/table-core#table-state`. A framework package's skills require the core package's, which it brings: `@tanstack/react-router` depends on `@tanstack/router-core`, and `@tanstack/react-table` on `@tanstack/table-core`.
- Skill names clash between packages that a project uses together. `table-state` and `migrate-v8-to-v9` are skills of both `@tanstack/react-table` and `@tanstack/table-core`. tRPC's 16 skills have generic names, such as `auth`, `caching`, `links` and `validators`.
- `@reduxjs/toolkit` 2.16.0 ships only category folders, `skills/<category>/<name>/SKILL.md`, with names such as `build-modern-redux-apps/modern-redux`. Agent Skills allows lowercase letters, digits and hyphens in a `name`, and the name must match the folder ([specification](https://agentskills.io/specification)), so these names break the format.
- Skills elsewhere in a package: `playwright-core` 1.62.1 keeps three in `lib/tools/skills/` for its own CLI to install, `@mastra/core` 1.87.0 one in `dist/docs/`, and `@tanstack/intent` 0.5.7 four in `meta/`.

**Verdict:** worth it. The share is small but growing, it sits in libraries whose APIs change fast, and two package managers' tools already read the same folders.

## `llms.txt`

| Where | Packages |
| --- | --- |
| Both projects, whole tree | only packages with a harness: `@tenphi/tasty` 3.19.3 and 3.19.4 (`docs/llms.txt`), `@tenphi/glaze` 3.4.0 and 3.4.1 (`harness/docs/llms.txt`) |
| 151 hand-picked packages | 1: `next` 16.5.1, `dist/docs/llms.txt`, next to 751 pages |
| 489 popular packages | none |

No package ships `llms.txt` at its root.

**Verdict:** too rare to read by itself, and no fixed place to read it from. A project points harnesspm at the folder instead, such as `dist/docs` for Next.js, and an `llms.txt` there is the index, as for any docs folder ([spec 2.7](../spec/02-package-format.md#27-docs)).

## `docs/` folders

| Where | Packages, with their `.md` and `.mdx` count |
| --- | --- |
| Both projects | with a harness: `@tenphi/tasty` (19), `@tenphi/eslint-plugin-tasty` (45), `@harnesspm/cli` 0.20.0 (15). Without: `@tabler/icons` 3.41.1 and 3.33.0 (29 and 28, export guides), `eslint-plugin-sonarjs` 4.2.2 (295 rule pages), `undici` 5.28.5 and 7.25.0 (26 and 42), `npm-run-all` 4.1.5 (4), `@adobe/css-tools` 4.4.4 (4), `wcwidth` 1.0.1 (1) |
| 151 hand-picked packages | `ai` 7.1.1 (309), `@upstash/redis` 1.41.1 (206), `@mui/material` 9.6.0 (134), `turbo` 2.11.14 (104), `react-router` 8.5.3 (86), `fastify` 5.12.8 (41), `pino` 10.4.0 (14), `date-fns` 4.4.0 (9), `@ai-sdk/openai` 4.0.130 (1); in `dist/docs/`: `next` 16.5.1 (751), `@mastra/core` 1.87.0 (432) |
| 489 popular packages | 18, among them `@base-ui/react` (80), `agents` (50), `@earendil-works/pi-coding-agent` (43), `memfs` (7), and eleven `@ai-sdk/*` providers with one page each |

**Verdict:** too noisy to use by itself. Some folders are the best docs an agent could get at the installed version; others are rule pages, export guides or one stub page. Only the project knows which help its agents, so it names the folder.

## `AGENTS.md` and `CLAUDE.md`

| Package | Speaks to |
| --- | --- |
| `next` 16.5.1 | Users' agents: the block that Next.js writes into a project's `AGENTS.md`, which points at `dist/docs/` |
| `effect` 4.2.1, `@effect/sql-pg` 4.2.1, `@effect/sql-d1` 4.2.1 | Users' agents: "This documentation covers the Effect library" |
| `@supabase/supabase-js`, `@supabase/storage-js`, `@supabase/realtime-js` 2.120.0 | Users' agents: "When helping a user work with this package" |
| `recharts` 3.11.3 | Contributors: "This is Recharts repository", with install steps for the repository |
| `@tenphi/glaze` 3.4.0 and 3.4.1 | Contributors: a package overview for work on the package; its users get the harness |
| `sitemap` 9.0.1 (`CLAUDE.md`, through `@astrojs/sitemap` 3.7.2) | Contributors: "guidance to Claude Code … when working with code in this repository" |

`effect` 4.2.1 and the two `@effect/sql-*` packages also ship a `CLAUDE.md`.

**Verdict:** not by itself. Most of these files speak to users, but nothing in a file says which audience it has, and each is written as always-on instructions. harnesspm never makes implicit text always on. A project that wants one, such as Effect's, maps it as docs.

## How other tools use these files

| Tool | Reads | Which dependencies | Consent |
| --- | --- | --- | --- |
| [pnpm](https://pnpm.io/agent-skills) 12.11+ | `skills/<name>/SKILL.md` and category folders up to three levels below `skills/` | Direct dependencies of each project, workspaces included | Links nothing until `pnpm approve`. The `permissions` setting holds `skills: true` or a list of skill names. |
| [TanStack Intent](https://tanstack.com/intent/latest/docs/concepts/trust-model) | `skills/` in installed packages | The whole tree, transitive dependencies included | An allowlist in `package.json#intent.skills`. Without one it still lists every package and warns; its docs say a future version will require it. Trust does not pass to dependencies. |

pnpm links each skill under its folder name into every `.<agent>/skills` folder that exists at the workspace root, such as `.claude/skills` and `.agents/skills`. When the name is taken, also by an entry pnpm did not create, it uses `pnpm-<package>-<skill>`, with `+` for the `/` of a scope. It lists its links in a `.gitignore` in each of those folders ([docs](https://pnpm.io/agent-skills)).

## What harnesspm took from this

- Root skills and valid skills in group folders, opt-in per package, as pnpm does. An entry may also name a package that a direct dependency brings, such as `@tanstack/router-core`, because TanStack's framework packages require their core's skills. harnesspm never follows `requires` by itself: `sync` names the package to list.
- On a name clash, a harness's skill and then the package closer to the project keep the name. The other skill is linked as `<plugin>-<name>`, as pnpm links `pnpm-<package>-<skill>`, so both stay usable.
- No `llms.txt`, `docs/` or `AGENTS.md` read by itself. The project names a folder or a file of a dependency as its docs. The report names the candidates: the folder of an `llms.txt`, else `docs/` or `dist/docs/`, with the number of pages.
- A link that already leads to the same skill, such as pnpm's, is left alone, so one skill is not linked twice.
- Skills with invalid names, dependencies' `AGENTS.md` and other cases wait in [spec 13.12](../spec/13-open-questions.md#1312-removed-in-review), each with what would bring it back.
