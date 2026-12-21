---
"@harnesspm/cli": patch
---

Codex now gets write access to the working copy of an added harness, as Claude Code does: `writable_roots` in harnesspm's block of `~/.codex/config.toml`. When your own `config.toml` has a `[sandbox_workspace_write]` table or uses permission profiles (`default_permissions`), harnesspm leaves it as it is, and `status`, `doctor` and your `sync` say which folders to add there.
