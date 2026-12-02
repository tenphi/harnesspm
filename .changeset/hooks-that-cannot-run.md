---
"@harnesspm/cli": patch
---

Hooks that cannot run no longer repeat an error on every tool call. While the installed CLI file is missing, such as during a reinstall, a hook ends quietly, and a `SessionStart` notice tells the agent that the project's hooks are off. When the runner refuses a hook's script, such as after a rebase that changed the lock, the agent hears it once per session and the call goes on, where it used to block every matching call with exit 2. A refusal now sends a `run` event with the outcome `refused`.
