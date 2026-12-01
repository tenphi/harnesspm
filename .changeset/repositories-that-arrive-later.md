---
"@harnesspm/cli": patch
---

A clone inside another project is now a project of its own: harnesspm stops looking for `harnesspm.json` at the clone's git root, so `npx -y @harnesspm/cli -C <clone> sync` gives a clone in a folder that the outer repository ignores its project entries instead of syncing the outer project. When an agent runs `add` for a harness with project entries, it also prints the step for a repository that arrives later in the session. The docs now cover repositories that arrive during a session: what to run, which layouts later sessions keep current, and what each agent loads by itself.
