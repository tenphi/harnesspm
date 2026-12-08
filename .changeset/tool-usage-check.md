---
'@harnesspm/cli': minor
---

`check` warns about a tool (a script with a `description`) without a `usage`, since `help <tool>` cannot then say which arguments it takes. `"usage": ""` declares a tool that takes none. `help <tool>` now puts a one-line usage into its run command, such as `run kit:tokens <part of a name> [--json]`, instead of a separate `Usage:` line and `[args]`.
