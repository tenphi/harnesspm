---
"@harnesspm/cli": patch
---

The lock names a dependency's patch by its package path, such as `@acme/ui/harness/dev.harnesspm/patches/colors.patch.md`, instead of the folder the package manager installed the package in. With pnpm, a bump of one of the package's peers no longer makes `harnesspm.lock.json` out of date, and an upgrade that changes a patched section is reported again. A lock written by 0.22.0 or earlier still counts as up to date, and the next `sync` renames its patches.
