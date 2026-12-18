# Prior art

Tools and conventions for sharing agent harness, checked in November 2026. The question for each: does it move harness **from installed npm packages**, **through dependency chains**, with **per-unit overrides**, **rules as well as skills**, for **Claude Code and Codex**?

## Summary

| Tool | npm, installed version | Transitive | Per-unit override | Rules and docs | Claude Code | Codex | State |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [aicm](https://github.com/ranyitz/aicm) | ✅ presets are npm packages | ✅ nested presets | ❌ last one wins | ✅ | ✅ | ✅ | **Deprecated** |
| [rulesync](https://github.com/dyoshikawa/rulesync) | ⚠️ experimental npm source; fetches exact versions from the registry | ❓ | ⚠️ by name | ⚠️ rules and skills from sources | ✅ | ✅ | Very active |
| [Microsoft APM](https://github.com/microsoft/apm) | ❌ git only | ✅ | ⚠️ | ✅ | ✅ | ✅ | Active, Python |
| [TanStack Intent](https://tanstack.com/intent/latest/docs) | ✅ | ⚠️ scans installed packages | ⚠️ allowlist | ❌ skills plus a pointer block | ✅ | ✅ | Alpha |
| [Vercel `skills`](https://www.npmjs.com/package/skills) sync | ✅ | ⚠️ manual chains | ⚠️ include/exclude | ❌ skills only | ✅ | ✅ | Sync is experimental |
| [pnpm](https://pnpm.io/agent-skills) 12.11+ | ✅ | ❌ direct dependencies | ⚠️ approve per skill | ❌ skills only | ✅ | ✅ | Built in |
| [nodus](https://docs.rs/crate/nodus/0.2.1/source/README.md) | ❌ git and local | ✅ | ❌ | ⚠️ | ✅ | ⚠️ | Early |
| [AGENTS.lock](https://github.com/luml-ai/AGENTS.lock), [dotagents](https://github.com/getsentry/dotagents) | ❌ git | ❌ | ❌ | ⚠️ | ✅ | ✅ | Early |
| Claude Code plugins | ✅ npm source in a marketplace | plugin dependencies | whole plugin only | ❌ no always-on rules | ✅ | ❌ | Stable |

## Notes

- **aicm** had the closest model: npm presets, nested presets, managed blocks in `AGENTS.md` and `CLAUDE.md`. Its README says it is no longer maintained.
- **rulesync** converts one source folder into files for dozens of agents. It is a format converter, not a bridge between packages: it does not read what is installed in `node_modules` and does not resolve dependency chains.
- **APM** resolves a full dependency tree for several agents, but only from git, so its versions can drift from the npm versions a project installed.
- **Next.js 16.3** ships its docs inside the package and writes a managed block into `AGENTS.md` that points at them. It retired its "knowledge" skills in favor of that block. ([blog](https://nextjs.org/blog/next-16-3-ai-improvements))
- **Vercel's agent evaluation** found that a short docs index in `AGENTS.md` beat skills that agents had to choose to load. ([blog](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals))
- **pnpm 12.11** looks for skills in `skills/<name>/SKILL.md` at the root of each direct dependency during `pnpm install`, and in category folders up to three levels below `skills/`. It links nothing until a person approves the package with `pnpm approve`, then links the skills into the agent folders that exist, such as `.claude/skills` and `.agents/skills`. It covers skills only, and no dependency chains. ([docs](https://pnpm.io/agent-skills)) A harness keeps its skills in `harness/skills/`, which pnpm does not see, or names its root `skills/` folder in `skills`, so that pnpm links them too and harnesspm writes no second link ([spec 2.4](../spec/02-package-format.md#skills-that-pnpm-links-too)). harnesspm reads the root `skills/` folder of a package without a harness only when the project lists it ([implicit-harnesses.md](implicit-harnesses.md)).
- **TanStack Intent** finds `skills/` in every installed package, transitive ones included, and uses a package's skills when the project's allowlist in `package.json#intent.skills` names it. Without an allowlist it still lists every package and warns; its docs say a future version will require one. Trust does not pass to a package's dependencies. `intent install` writes a pointer block into `AGENTS.md`. ([trust model](https://tanstack.com/intent/latest/docs/concepts/trust-model), [docs](https://tanstack.com/intent/latest/docs))
- **Earlier `package.json` field proposals** for agent assets were closed. harnesspm therefore uses a folder, not a field.

## Conclusion

No tool combines npm as the source, transitive layering, per-unit overrides, rules as well as skills, and executable units with trust. harnesspm builds that part and reuses standards for everything else ([11-standards.md](../spec/11-standards.md)).
