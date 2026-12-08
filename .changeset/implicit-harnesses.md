---
"@harnesspm/cli": minor
---

Use skills and docs from dependencies that ship no harness: list a package in `implicit` in `harnesspm.json` to link its root `skills/` folder (the one pnpm and TanStack Intent read) or to use a docs folder or file, such as `"docs": "README.md"`. `status` and `init` name the direct dependencies that ship skills without a harness.
