---
"@harnesspm/cli": patch
---

Telemetry: events from commands that Codex's model runs now carry the session, from `CODEX_SESSION_ID` (or `CODEX_THREAD_ID` on a Codex before 0.148), so Codex sessions can be counted like Claude Code ones.
