---
"@harnesspm/cli": minor
---

A hook run that grants the repository's entries outside the reviewed state now says so: `sync` prints them, the `sync` telemetry event carries `granted`, and `status` lists them until the change is reviewed.
