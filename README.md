# [![harnesspm — Ship context with your code.](https://raw.githubusercontent.com/tenphi/harnesspm/main/assets/harnesspm-banner.jpg)](https://harnesspm.tenphi.me/)

**harnesspm gives Claude Code and Codex the rules, docs, skills and tools your npm dependencies ship. The guidance matches the versions you install.**

Ask your agent to add a Save button. It can find the existing `Button` in your design system, check which props your version supports and follow the library’s styling rules. You don’t have to paste the same docs into every chat.

[Docs](https://harnesspm.tenphi.me/) · [CLI reference](https://harnesspm.tenphi.me/reference/cli/) · [Examples](https://harnesspm.tenphi.me/#in-real-projects) · [npm](https://www.npmjs.com/package/@harnesspm/cli)

## Quick start

Run this once in your project root.

```sh
npx -y @harnesspm/cli init
```

Or ask your agent to handle setup.

```text
Run `npx -y @harnesspm/cli init` in this project and do what it prints.
```

**Your agent can use the rules, docs and skills right away.** `init` installs the CLI as a dev dependency and runs `sync`. It adds the package index and lookup commands to `AGENTS.md` and makes `CLAUDE.md` import it. Future full installs refresh the files automatically.

Review and commit the files in the report. Scripts, hooks and MCP servers stay off until you [trust their package](https://harnesspm.tenphi.me/guides/trust/). To review pending tools, run `npx -y @harnesspm/cli approve` in your own terminal.

Requires Node.js 20+ and npm, pnpm, Yarn 1 or Yarn 4 with the `node-modules` linker. [Full setup guide](https://harnesspm.tenphi.me/guides/setup/)

## What changes when you install a package?

A **harness** is the guidance and tools a library ships for coding agents in its `harness/` folder. A library can also pass on the harnesses of packages it builds on.

The [example app](https://harnesspm.tenphi.me/#how-it-works) has one direct dependency, `@acme/ui`. That package brings three harnesses.

| Package | What your agent can do |
| --- | --- |
| `@acme/ui` | Look up existing components before writing a new one. |
| `@acme/styles` | Follow the styling rules for the file it’s editing. |
| `@acme/colors` | Find the color rules and, with approval, check contrast. |

**Upgrades are reviewable.** When a dependency changes, `harnesspm.lock.json` records which rules, skills and tools changed. Run `npx -y @harnesspm/cli diff` on the upgrade branch to read the changes before merging.

If a dependency ships docs or skills without a harness, you can [use them directly](https://harnesspm.tenphi.me/guides/use/#packages-without-a-harness).

## Make it yours

| I want to… | Start here |
| --- | --- |
| See what my agent gets | Run `npx -y @harnesspm/cli` for a [project report](https://harnesspm.tenphi.me/guides/setup/#5-check-the-setup). |
| Find out why a rule applies | Run `npx -y @harnesspm/cli why <ID>` with the ID from `AGENTS.md`. [Patch just the section you need](https://harnesspm.tenphi.me/guides/change-upstream/). |
| Ship instructions with my library | Run `npx -y @harnesspm/cli new rule usage` in the library to [create a manifest and your first rule](https://harnesspm.tenphi.me/guides/share/). |
| Bring my workflow to every repository | [Add a personal or team harness](https://harnesspm.tenphi.me/guides/add-your-own/) once per machine. Its files stay out of project commits. |

[Telemetry](https://harnesspm.tenphi.me/guides/telemetry/) is off by default. If your team enables it, events go only to your own handler and omit arguments, prompts and file contents.

## Project resources

harnesspm stands for *harness package manager*. The npm package is `@harnesspm/cli` and the installed command is `harnesspm`.

[Specification](https://github.com/tenphi/harnesspm/blob/main/docs/spec/README.md) · [Agent support and sources](https://github.com/tenphi/harnesspm/blob/main/docs/research/agent-capabilities.md) · [Changelog](https://github.com/tenphi/harnesspm/blob/main/CHANGELOG.md) · [MIT license](https://github.com/tenphi/harnesspm/blob/main/LICENSE)
