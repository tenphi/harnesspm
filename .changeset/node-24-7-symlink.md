---
"@harnesspm/cli": patch
---

`sync` moves a link to a folder, such as a skill link, to its new target on Node.js 24.7.0 too. There, it failed with `EEXIST` and left the old link in place.
