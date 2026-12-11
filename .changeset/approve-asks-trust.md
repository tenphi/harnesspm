---
"@harnesspm/cli": minor
---

`harnesspm approve` asks about trust. In a person's terminal, it shows each package whose scripts, hooks or MCP servers wait, with what each tool does, and asks `Trust <package>? [y/p/N]`: `y` writes `true`, `p` writes `"pin"`, Enter skips. `approve <package>` trusts one package without a question, and `--pin` pins it. The answers go into `trust` in `harnesspm.json`, keeping its other fields and indent. It never asks in CI, a cloud session or an agent's shell, each question waits 60 seconds at most, and Ctrl+C changes nothing. `approve` now also refuses to run in the shells of Gemini CLI, Cursor's agent and other agents that mark them.
