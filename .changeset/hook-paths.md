---
"@harnesspm/cli": minor
---

Hooks can name `paths`, the patterns a file-scoped rule uses, such as `["**/*.{ts,tsx}"]`: the hook then runs only for a tool call about a matching file. Claude Code gets an `if` condition per tool and pattern and starts no process for other files; for Codex, the runner checks the patterns before it loads the harness, in about a third of the time a run takes. In a folder above several repositories, an edit hook gets an `if` condition for its project's folder, so another repository's edit starts nothing.
