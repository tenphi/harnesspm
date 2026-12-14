---
"@harnesspm/cli": minor
---

A script can run the package's own command from `bin` in `package.json`, with `"bin": "<command>"` and optional `"args"` that go first, instead of a wrapper file in `harness/`. `run` also starts any script file whose `#!` line names `node` with Node.js, so a file without the executable bit still runs.
