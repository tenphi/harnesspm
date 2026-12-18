---
"@harnesspm/cli": minor
---

A harness can keep its skills in the package-root `skills/` folder with `"skills": "../skills"` in `plugin.json`, so that pnpm links them in projects without harnesspm too. In a project with both, `sync` writes no second link where pnpm already links a dependency's skill, a replacement included, and `check` validates that folder and that `files` ships it, as it does a `replace` folder outside `harness/`.
