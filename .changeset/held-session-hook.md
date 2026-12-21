---
"@harnesspm/cli": patch
---

When an agent runs `add` or `remove`, the `SessionStart` hook and write access now wait for a person like every other entry an agent cannot grant: `sync`, `status` and `doctor` list them under "Waiting for a person", and `approve` writes them. Before, `approve` left the hook out and `status` said "Ready". `remove` also keeps a hook you declined with `--no-hook` away.
