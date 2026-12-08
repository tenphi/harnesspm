---
"@harnesspm/cli": patch
---

`diff` checks an old version against the package manager's lockfile at that commit when the old `harnesspm.lock.json` has no integrity, and warns when it cannot check the download.
