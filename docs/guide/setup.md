---
description: Connect your project to Claude Code and Codex. Your agent gets the rules and docs for the packages you install.
hero: {}
---

# Get started

> **In short**
>
> - Run [`init`](#1-run-init) once. It runs `sync` and updates `AGENTS.md` for you.
> - Review and commit the files in the report.
> - Rules, docs and skills work immediately. You decide which tools can run.

You need Node.js 20 or later and npm, pnpm, Yarn 1 or Yarn 4 with the `node-modules` linker. Choose [the terminal](#1-run-init) or ask your agent to run the same command.

## Ask your agent

```text
Run `npx -y @harnesspm/cli init` in this project and do what it prints.
```

Once your agent reports what changed, [review the files](#2-commit-what-init-lists). Skip the next step.

## 1. Run `init`

If you’re setting up the project yourself, run this at the project root.

```shell
npx -y @harnesspm/cli init
```

`init` installs the CLI as a dev dependency, creates `harnesspm.json` and runs `sync`. Open `AGENTS.md` to see the result. The block between `BEGIN:harnesspm` and `END:harnesspm` lists the packages, their rules and docs, and the commands to read more. `CLAUDE.md` imports that file. **You can start working now.** There’s no prompt to paste or section to write by hand.

Here’s what to look for in the report. The example app installs `@acme/ui`, which brings `@acme/colors` and `@acme/styles`. The fourth package is harnesspm itself. The package names are fictional and the output comes from the CLI.

```text
$ npx -y @harnesspm/cli init
Installed @harnesspm/cli as a dev dependency (npm i -D)
Wrote harnesspm.json, the "postinstall" script (syncs on every install), CLAUDE.md (imports AGENTS.md), .gitignore (/.harnesspm/)
harnesspm: 6 rules, 5 skills, 4 docs from 4 packages. Agents find them through the block in AGENTS.md.

Rules, docs and skills work now.
…
```

## 2. Commit what `init` lists

Read the generated instructions like code. Review the `To commit` line and stage those files. In the example app with npm, that looks like this.

```shell
git add .gitignore AGENTS.md CLAUDE.md harnesspm.json harnesspm.lock.json package.json package-lock.json
git commit -m "chore: set up harnesspm"
```

The list depends on your package manager and what Git sees as changed. Text outside the generated block stays yours. Local settings, links and copies of the package docs stay on your machine. See [files harnesspm writes](./reference/config.md#files-harnesspm-writes).

## 3. Turn on a package's tools

This step is optional. **Waiting for a person** means that some tools are off. Your sync can still be healthy. To review scripts, hooks and MCP servers, run this in your own terminal.

```shell
npx -y @harnesspm/cli approve
```

```text
@acme/styles 3.4.1: 1 script, 1 hook
  acme-styles:check — Check the styles in a file · no prompt · a PostToolUse hook runs it
Trust @acme/styles? [y/p/N]
```

Press Enter to leave the package off, `p` to approve this version or `y` to include future versions. A tool marked `no prompt` asks to run without an agent permission prompt. Review the changes to `harnesspm.json` and the lock before committing them. See [how trust works](./trust.md#trust-a-package).

## 4. Keep it current

`init` adds a script to `package.json`. A full install runs `sync` through `postinstall` in a private package or `prepare` in a published one. An install without dev dependencies skips it.

| What changed | What to do |
| --- | --- |
| You cloned a configured project | Run a full install such as `npm ci`, `pnpm install` or `yarn`. |
| You added or removed a package with npm or pnpm | Run `npx -y @harnesspm/cli sync`. These commands skip the project’s install script. |
| You edited `harnesspm.json` or your harness | Run `npx -y @harnesspm/cli sync` and review the diff. |
| You use Yarn 4 with `prepare` | Run `yarn harnesspm sync` after installs. [Yarn 4 skips this script](https://github.com/tenphi/harnesspm/blob/main/docs/research/package-managers.md). |

In CI, check that the pull request includes the updated files.

```yaml
- run: npm ci
- run: npx -y @harnesspm/cli sync --check
```

With `CI=true`, the install refreshes only local files. `--check` compares the committed block and lock without writing them. A job that commits generated changes can use `sync --write`.

## 5. Check the setup

Run `npx -y @harnesspm/cli` to see which packages contributed instructions and whether the files are current. `status` shows the same report. `doctor` also returns a failing exit code when a check fails.

Look for both checks under **Outputs**. In this example, the files are current even though the app hasn’t enabled any tools.

```text
$ npx -y @harnesspm/cli
…
📝 Outputs
  ✅ Committed outputs are up to date
  ✅ 40 per-machine outputs in place
⏳ Waiting for a person
…
✅ Ready. Nothing to fix.
```

## If sync didn’t run

If the block is missing or out of date, check that you’re in the project containing `harnesspm.json`. Install its dependencies, including dev dependencies. Then regenerate the block and check the result.

```shell
npx -y @harnesspm/cli sync
npx -y @harnesspm/cli doctor
```

If a check fails, follow the fix in the report. If you need a rule while you fix the sync, read it directly with `npx -y @harnesspm/cli help <package>`. Leave the generated block to `sync`. If the block is current but one package is missing, check [which packages count](./use.md#which-packages-count) and [packages without a harness](./use.md#packages-without-a-harness).

## Why one step

Your project decides which instructions to share. Installing a dependency alone leaves that choice with you. Running `init` once makes the instructions and future changes visible in Git.

## Next

- [See what your agents get](./use.md#what-your-agents-get) and how to review [an upgrade](./use.md#upgrades).
- [Publish a harness](./share.md) with a library or [add personal rules](./add-your-own.md) across repositories.
- [Ask your agent](./ask-your-agent.mdx) to explain a rule or adapt it for your team.
