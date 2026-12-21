---
description: Follow one dependency from your package manager to the instructions your agent sees.
hero: {}
---

# Use a package’s harness

> **In short**
>
> - Run [setup](./setup.md) once. A full install refreshes the generated files.
> - Open `AGENTS.md` for the index and use `help` to read a complete rule.
> - Review package upgrades with `diff` before you merge.

## Which packages count

In the example app, `@acme/ui` is a direct dependency. Its manifest lists `@acme/colors` and `@acme/styles` in `extends`. All three contribute instructions, even though the app only installs one directly.

harnesspm reads the `dependencies`, `devDependencies` and `optionalDependencies` in your project. It follows `extends` in their harnesses. A library’s development tools stay private to that library. Discovery only reads files.

## What your agents get

When `init` runs `sync`, the project’s `AGENTS.md` gets a managed block. Your agent now has an index of the installed guidance and the commands to look up the details. There’s no need to paste the rules into a prompt.

For example, when you ask for a button, the entry for `@acme/ui` points to its component rules and docs. You can follow the same path yourself.

```shell
npx -y @harnesspm/cli help @acme/ui
```

`help` shows the rules with your project’s patches applied. Each entry has an ID. Use `npx -y @harnesspm/cli why acme-ui:rules/usage` to [trace that rule](./change-upstream.md#find-the-source).

| Unit | Where to find it |
| --- | --- |
| Always-on rule | A compact entry in `AGENTS.md` with its title, summary and `help` command. |
| File-scoped rule | A pointer to the rule and the paths it covers. |
| On-demand rule | A pointer with a description of when to read it. |
| Docs | A link to the installed package’s docs index. |
| Skill | Links in `.claude/skills/` and `.agents/skills/`. |
| Sub-agent | Files in `.claude/agents/` and `.codex/agents/`. |
| Script | A tool entry after you trust the package. `help <tool>` shows its usage. |
| Hook, MCP server or permission | Each agent’s settings, subject to [trust rules](./trust.md#what-needs-trust). |

If the block is missing, [check the sync](./setup.md#if-sync-didnt-run). If one package is missing, check whether it ships a harness.

## Upgrades

After an upgrade, [make sure sync ran](./setup.md#4-keep-it-current) before you review the pull request.

Check `harnesspm.lock.json` first. It records versions, integrity data and a hash for every unit. A change to a script’s body can leave `AGENTS.md` untouched. Here, `@acme/ui` 4.3.0 changed just its `tokens` script.

```diff
     "@acme/ui": {
-      "version": "4.2.0",
+      "version": "4.3.0",
       "plugin": "acme-ui",
-      "integrity": "sha512-…"
+      "integrity": "sha512-…"
     },
 …
     "acme-ui:scripts/tokens": {
       "kind": "scripts",
-      "hash": "54ba39c0298593bc"
+      "hash": "b4f381cc92ff3643"
```

Run `diff` on the branch to read the changes. This project [trusts](./setup.md#3-turn-on-a-packages-tools) `@acme/ui` across versions, so check the new code before merging.

```text
$ npx -y @harnesspm/cli diff
harnesspm diff: merge base with origin/main (…) → this folder

📦 Packages
  ~ @acme/ui 4.2.0 → 4.3.0

🧩 Units
  ~ acme-ui:scripts/tokens (@acme/ui 4.2.0 → 4.3.0)

🔐 Trust
  @acme/ui is trusted, so the changed acme-ui:scripts/tokens runs without a person's approval

📄 @acme/ui 4.2.0 → 4.3.0

diff --git @acme/ui@4.2.0/harness/dev.harnesspm/scripts/tokens.mjs @acme/ui@4.3.0/harness/dev.harnesspm/scripts/tokens.mjs
index 74ca3ba..3ae767e 100644
--- @acme/ui@4.2.0/harness/dev.harnesspm/scripts/tokens.mjs
+++ @acme/ui@4.3.0/harness/dev.harnesspm/scripts/tokens.mjs
@@ -3,3 +3,4 @@ const part = process.argv[2] ?? '';
 for (const [name, [light, dark]] of Object.entries(tokens)) {
   if (name.includes(part)) console.log(`${name}  light ${light}  dark ${dark}`);
 }
+if (!Object.keys(tokens).some((name) => name.includes(part))) console.log(`No token has "${part}" in its name.`);
```

It compares the lock where your branch meets the default branch with the lock in your folder. It lists the packages and units that changed, then the text diff of each changed rule, skill, docs page and tool, at its path in the package. It downloads the old version as `fetch` does, checks its integrity, and runs none of its code. For a trusted package, it names the changed tools that run without a person's approval. `diff main` or `diff <commit>` compares with another commit. Units of your project's own harness point at `git diff`, which already shows them.

When an upgrade changes a section that your patch replaces or removes, `sync` warns and names the section, because your patch may be out of date.

## Packages without a harness

Run `npx -y @harnesspm/cli status` to find dependencies that already ship docs or skills. Check the suggested folders. If a package has useful material but no `harness/`, opt into just the parts you want in `harnesspm.json`.

```json
{
  "implicit": {
    "@acme/router": { "skills": true },
    "@acme/charts": { "docs": "dist/docs" }
  }
}
```

Run `npx -y @harnesspm/cli sync`. In this example, the agent gets the router’s skills and the charts documentation. The index marks each package with `(no harness)`.

- **Skills.** harnesspm looks for `skills/<name>/SKILL.md` and `skills/<group>/<name>/SKILL.md`. It removes `allowed-tools` and `hooks` until you [trust the package](./trust.md). It skips links pnpm already created.
- **Docs.** Choose a directory or a single Markdown or MDX file. An `llms.txt` in the directory becomes the index. A single file gets a direct link.
- **Dependencies.** You can also list an indirect dependency such as `@acme/router-core`. If a skill requires other skills, `sync` suggests the missing entry. If the package ships its own harness, that takes precedence.

The package name supplies the ID prefix. For example, `@acme/router` gives `acme-router:skills/<name>`. Use the ID with `why`, `help` or `exclude`. When two skills share a name, a harness’s skill takes priority, then the closer package’s skill. The other gets a prefix such as `acme-router-core-auth`. See the [resolution rules](https://github.com/tenphi/harnesspm/blob/main/docs/spec/03-resolution.md#38-implicit-harnesses) and [package survey](https://github.com/tenphi/harnesspm/blob/main/docs/research/implicit-harnesses).

## Stable paths

Package managers put packages in different places. harnesspm links each harness package to one stable path in `node_modules/.harnesspm/pkgs/`, and the block uses only these paths. So the same block works on every machine and with every package manager.

A job that does not install dependencies, such as a review bot, runs `npx -y @harnesspm/cli fetch`. It downloads only the harness packages in the lock, checks their integrity, and fills the same paths. It runs no package code. The lock takes each package's integrity from `package-lock.json`, `pnpm-lock.yaml` or Yarn 1's `yarn.lock`. With Yarn 4, `fetch` downloads without that check and says so for each package.

## From another folder

An agent often works in a clone below its session's folder, such as `work/app`, when the repository it starts in tells it to clone what a task needs. The cloning repository needs nothing from harnesspm. The commands at the top of the clone's managed block tell the agent what to do:

```bash
npx -y @harnesspm/cli -C work/app help                          # the clone's packages, one line each
npx -y @harnesspm/cli -C work/app help @acme/ui                 # one package's rules, docs, tools and skills
npx -y @harnesspm/cli -C work/app help acme-ui:tokens           # a tool's usage, without running it
npx -y @harnesspm/cli -C work/app run acme-ui:tokens surface    # run it, from the session's folder
```

- `-C <dir>` goes before the command, as in `git -C`. Every command takes it.
- The script runs in the current folder, so file arguments stay valid. The `run` event goes to the clone's telemetry handler.
- A clone that is not installed works too. `help` fetches its harness packages first, and `help <tool>` never runs the script; fetching only downloads and checks integrity. Self-contained scripts then run. A script that needs a package of the clone's install says so and names the install command.
- The clone's hooks and allow rules do not apply: agents read them only from the folder the session starts in. A sync in that folder fixes the hooks, below.

### Sessions that start above your repositories

When you start sessions in a folder that holds several clones, such as `~/work` with `app` and `ui-kit` in it, run this once there, after the clones are installed:

```bash
cd ~/work && npx -y @harnesspm/cli sync
```

- Each repository's hooks then run in sessions that start in `~/work`, with `-C <repository>`, so edit checks and telemetry work there too.
- A block in `~/work/AGENTS.md`, which `~/work/CLAUDE.md` imports, names each repository, its `AGENTS.md` and its `help` command, so the agent knows where the rules are.
- Each repository's own sync, such as its install's, keeps its entries there current. Allow rules, MCP servers and skills stay in the repositories.
- A job runner that starts in a work folder runs the same command in its checkout step, after the install. Its hooks usually reach a running session at its next tool call, and at the latest at its next start or resume; tools work at once through the block commands.
- Keep the block near the top of `AGENTS.md`: agents often read only the first lines. `status` warns when the block starts past line 30.

## One version per package

The block points at one path per package, so harnesspm uses one version of each package in a repository. A direct dependency wins. Otherwise the copy closest to your project in the `extends` chain wins, then the highest version. harnesspm warns and names the versions. See [one package, several versions](https://github.com/tenphi/harnesspm/blob/main/docs/spec/03-resolution.md#35-one-package-several-versions).

## Keep the always-on text small

Always-on text is in every session. The managed block names each rule and tool in one line, so it stays small with many packages and workspaces. `npx -y @harnesspm/cli status` reports the size for each agent:

```text
📏 always-on     Codex 1.7 KiB of 32 KiB · Claude Code 31 lines
```

By default [Codex](https://developers.openai.com/codex/guides/agents-md/) reads up to 32 KiB of combined project instructions. [Claude Code](https://code.claude.com/docs/en/memory) recommends keeping each `CLAUDE.md` under 200 lines. `status` and `doctor` warn if a block is at risk of being cut off. Move the entire block above long hand-written instructions and `sync` will keep it there. You can also [exclude units](./change-upstream.md#replace-or-exclude-a-unit) you don’t use.

## More

- [Resolution](https://github.com/tenphi/harnesspm/blob/main/docs/spec/03-resolution.md) in the specification: layers, `extends` and priority.
- [Outputs](https://github.com/tenphi/harnesspm/blob/main/docs/spec/04-outputs.md) in the specification: every file harnesspm writes for each agent.
