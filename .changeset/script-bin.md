---
"@harnesspm/cli": minor
---

A script can run the package's own command from `bin` in `package.json`, with `"bin": "<command>"` and optional `"args"` that go first, instead of a wrapper file in `harness/`. `run` also starts a script file that lost its executable bit, and whose `#!` line names `node`, with Node.js and that line's options. `check` now fails on an unknown field in a script.
