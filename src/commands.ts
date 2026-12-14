// CLI commands (spec chapter 10).
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  caller,
  configFileFor,
  entryFolders,
  entryPackage,
  fetchSource,
  loadAdded,
  parseSource,
  readList,
  updateSource,
  writeList,
  type AddedHarness,
  type Scope,
} from './added.ts';
import { checkHarness } from './check.ts';
import { checkLocalFiles, excludeWritable, formatFinding, type Finding } from './doctor.ts';
import { addTrust, CONFIG_FILE, CONFIG_SCHEMA, type TrustValue } from './config.ts';
import { asker, askTrust, canAsk, type TrustQuestion } from './ask.ts';
import { loadHarnessPackage, NS, shippedDocs } from './manifest.ts';
import { emptyEntries, heldEntries, readHookGrant, trustOf, writeHookGrant, type HookGrant, type TrustState } from './exec-outputs.ts';
import { childProjects, childRepos, hasParentOutputs, isParentFolder, parentToSync, removeGone, writeParent, writePointer } from './parent.ts';
import { buildLock, LOCK_FILE, readLock, serializeLock, type Lock } from './lock.ts';
import { applyPlan, checkPlan, claudeImport, computePlan, repoStateFile, STATE_DIR, type Plan } from './outputs.ts';
import { fetchLocked, locateLocked } from './fetch.ts';
import { diffHarness } from './diff.ts';
import { createPatch, createUnit, KINDS, resolveTarget, type Kind } from './new.ts';
import { reviewedState, type Reviewed } from './reviewed.ts';
import { hookInput, skipsHook } from './hook-filter.ts';
import { Refused, refusedInHook, runMcp, runScript, type RunContext } from './run.ts';
import { DOCS_EXCLUDE, DOCS_PROBE, ownDocsIndex, pathTools } from './outputs.ts';
import { afterInit, EVERY_COMMAND, nextAfterNew, startText, version } from './start.ts';
import { alwaysOnText, blockRange, helpTarget, ruleBodyWithoutTitle, type PathFor } from './render.ts';
import { describeMembers, localRuleChanges, resolve, resolvePackageDir, rulesForDirectory, type FinalAgent, type FinalHook, type FinalMcp, type FinalPermissions, type FinalRule, type FinalScript, type FinalSkill, type Resolution, type ResolvedPackage } from './resolve.ts';
import { demoteHeadings } from './sections.ts';
import { tryFrontmatter } from './frontmatter.ts';
import { commandCaller, describeSend, outsideField, readIndex, readTelemetryState, sendEvent, type EventContext } from './telemetry.ts';
import { migrateSessionHook, userHeld, writeUserOutputs, writeUserSettings, type UserReport } from './user-outputs.ts';
import { HarnessError, NPX_ANY, OLD_PACKAGE_NAMES, PACKAGE_NAME, PACKAGE_NAMES, addExclude, agentShell, codexRun, gitExclude, gitExcludeFile, gitIgnoreSource, inCloudSession, insideDir, isDir, isFile, isRecord, readJson, readJsonIfExists, readTextIfExists, relPosix, runner, shellWord, writeIfChanged } from './util.ts';
import { spawnSync } from 'node:child_process';

export interface Output {
  log(line: string): void;
  warn(line: string): void;
}

const printWarnings = (out: Output, warnings: string[]): void => {
  for (const w of [...new Set(warnings)]) out.warn(`⚠️  ${w}`);
};

const plural = (count: number, word: string, many = `${word}s`): string => `${count} ${count === 1 ? word : many}`;

/**
 * Where a person grants what an agent could not. A Claude Code cloud session has no terminal of the person's, and its
 * container goes away, so there the setup script runs the command, before each new session starts (spec 9).
 */
const cloudStep = (what: string): string => `A Claude Code cloud session gives the person no terminal, so the environment's setup script grants this before each new session: ask them to add ${what} to it.`;
/** `withAdd` also names a person's own `add`, which grants entries of added harnesses; trusting a package needs only the install. */
function grantStep(projectDir: string, inTerminal: string, withAdd = true): string {
  if (!inCloudSession()) return inTerminal;
  const line = setupLine(projectDir);
  const install = line !== undefined ? `\`${line}\`` : "the project's install";
  return cloudStep(withAdd ? `${install}, or their own \`${NPX_ANY} add <source>\`,` : install);
}

const firstThree = (items: string[]): string => `${items.slice(0, 3).join('; ')}${items.length > 3 ? '; …' : ''}`;
const heldList = (report: UserReport): string => `${plural(report.held.length, 'entry', 'entries')} that an agent cannot grant (${firstThree(report.held)})${report.why !== undefined ? `, because ${report.why}` : ''}`;
const grantedList = ({ entries, why }: HookGrant): string => `${plural(entries.length, 'entry', 'entries')} that a hook run granted while ${why} (${firstThree(entries)})`;
/** A hook run grants what the working tree holds (spec 6.2, rule 4), so a person checks it: the line clears once the change is reviewed. */
const GRANTED_STEP = `A person checks the change with \`${NPX_ANY} diff\` and \`git diff\`. This clears once the repository is as reviewed again, or after their \`${NPX_ANY} approve\`.`;
const unwrittenList = ({ entries, branch }: NonNullable<UserReport['unwritten']>): string => `${plural(entries.length, 'entry', 'entries')} that ${branch} records (${firstThree(entries)})`;

/** The person's step for everything an agent cannot grant itself (spec 6.2, rule 4). */
const APPROVE = `A person runs \`${NPX_ANY} approve\` in their own terminal.`;
const WAITING = '⏳ Waiting for a person';

/**
 * Everything that waits for a person, one line each with the step that ends the wait: packages to trust or versions to
 * approve, and entries an agent's run held back (spec 6.2). What any sync writes is not a person's step.
 */
function waitingLines(report: UserReport, projectDir: string): string[] {
  return [
    ...new Set(report.pending),
    ...(report.held.length > 0 ? [`${heldList(report)}. ${grantStep(projectDir, APPROVE)}`] : []),
    ...(report.granted ? [`${grantedList(report.granted)}. ${GRANTED_STEP}`] : []),
  ];
}

function printWaiting(out: Output, lines: string[]): void {
  if (lines.length === 0) return;
  out.log(WAITING);
  for (const line of lines) out.log(`  - ${line}`);
}

/**
 * The repository to work on: the nearest folder with harnesspm.json, up to the root of the git repository, else that
 * root, else `cwd`. A repository's root ends the search, so a clone inside another project, such as in a folder that git
 * ignores there, is a project of its own (spec 7.7).
 */
export function findProjectDir(cwd: string): string {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    if (isFile(path.join(dir, CONFIG_FILE))) return dir;
    if (fs.existsSync(path.join(dir, '.git')) || path.dirname(dir) === dir) break;
  }
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' });
  return top.status === 0 ? top.stdout.trim() : cwd;
}

/** True when every direct dependency that is not optional is installed. */
function dependenciesInstalled(projectDir: string): boolean {
  const pkg = readJsonIfExists(path.join(projectDir, 'package.json'));
  if (!isRecord(pkg)) return true;
  if (!isDir(path.join(projectDir, 'node_modules'))) {
    const any = ['dependencies', 'devDependencies'].some((f) => isRecord(pkg[f]) && Object.keys(pkg[f] as object).length > 0);
    return !any;
  }
  for (const field of ['dependencies', 'devDependencies']) {
    const deps = pkg[field];
    if (!isRecord(deps)) continue;
    for (const name of Object.keys(deps)) if (!resolvePackageDir(name, projectDir)) return false;
  }
  return true;
}

interface Resolved {
  team?: Resolution;
  full: Resolution;
  added: AddedHarness[];
  mode: 'full' | 'added-only' | 'none';
  warnings: string[];
}

/** `addedOnly` resolves only the added harnesses, so the repository's own outputs stay as its own sync wrote them. */
function resolveAll(projectDir: string, options: { withAdded: boolean; addedOnly?: boolean }): Resolved {
  const warnings: string[] = [];
  const usesHarnesspm = !options.addedOnly && isFile(path.join(projectDir, CONFIG_FILE));
  const installed = usesHarnesspm && dependenciesInstalled(projectDir);
  if (usesHarnesspm && !installed) warnings.push('the dependencies are not installed, so the committed outputs are left as they are');
  const inRepo = gitExcludeFile(projectDir) !== undefined;
  const added = options.withAdded && process.env['CI'] !== 'true' ? loadAdded(inRepo ? projectDir : undefined, warnings) : [];
  const team = installed ? resolve(projectDir) : undefined;
  // Outside a git repository only user-scope harnesses load, and no repository outputs are written.
  const full = resolve(projectDir, { team: installed, added });
  const mode = installed ? 'full' : inRepo && added.length > 0 ? 'added-only' : 'none';
  return { ...(team ? { team } : {}), full, added, mode, warnings: [...warnings, ...(team?.warnings ?? []), ...full.warnings] };
}

/**
 * `check` compares and writes nothing. With `CI=true`, the committed outputs stay as they are unless `write` is set,
 * so that an install's sync cannot hide a missed sync from a later `sync --check` (spec 6.4, 10.1).
 */
export function sync(cwd: string, out: Output, options: { check?: boolean; write?: boolean; quiet?: boolean } = {}): number {
  if (options.check && options.write) throw new HarnessError('Use either --check or --write, not both.');
  if (options.check) return syncCheck(findProjectDir(cwd), out);
  const done = syncProject(cwd, out, options);
  printWaiting(out, waitingLines(done.report, done.projectDir));
  if (options.quiet) return 0;
  if (done.keptCommitted) out.log(`CI: committed outputs left as they are; \`${NPX_ANY} sync --check\` compares them, \`sync --write\` writes them.`);
  out.log(done.changed > 0 ? `harnesspm: ${done.what}. Updated ${plural(done.changed, 'file')}.` : `harnesspm: ${done.what}. Nothing changed.`);
  return 0;
}

function syncCheck(projectDir: string, out: Output): number {
  const { team, full, warnings } = resolveAll(projectDir, { withAdded: false });
  const plan = computePlan(team, full);
  printWarnings(out, [...warnings, ...plan.warnings]);
  const problems = checkPlan(projectDir, plan);
  for (const p of problems) out.log(`❌ ${p}`);
  if (problems.length > 0) {
    out.log(`Run \`${NPX_ANY} sync\` and commit the result.`);
    return 1;
  }
  out.log('✅ harnesspm outputs are up to date');
  return 0;
}

interface Synced {
  projectDir: string;
  /** What waits for a person: `sync` lists it, `init` shows its tools. */
  report: UserReport;
  /** What the sync covered, such as "6 rules, 5 skills, 4 docs from 4 packages". */
  what: string;
  mode: Resolved['mode'];
  changed: number;
  keptCommitted: boolean;
}

/** Writes every output, as `sync` does, and prints only the warnings. */
function syncProject(cwd: string, out: Output, options: { write?: boolean }): Synced {
  const projectDir = findProjectDir(cwd);
  const resolved = resolveAll(projectDir, { withAdded: true });
  const { full, mode } = resolved;
  const warnings = [...resolved.warnings];
  const changed: string[] = [];
  const report: UserReport = { pending: [], held: [] };
  const before = readLock(projectDir);
  const keepCommitted = process.env['CI'] === 'true' && options.write !== true;
  let keptCommitted = false;
  const model = caller() === 'model';
  if (mode !== 'none') {
    const written = writeProject(projectDir, resolved, { keepCommitted, model, parentHooks: true }, report);
    warnings.push(...written.warnings);
    changed.push(...written.changed);
    keptCommitted = written.keptCommitted;
  }
  // A folder above git repositories, such as `/home/user` in a cloud session with several: each repository gets the
  // per-machine outputs of the added harnesses (spec 4.10). Only those: the repository's own outputs belong to its own
  // install, whose harnesspm may be another version than the one that runs here. CI ignores added harnesses.
  const repos = mode === 'none' && process.env['CI'] !== 'true' && resolved.added.length > 0 ? childRepos(projectDir) : [];
  const applied: string[] = [];
  for (const repo of repos) {
    const sub = resolveAll(repo, { withAdded: true, addedOnly: true });
    if (sub.mode === 'none') continue;
    const name = path.basename(repo);
    const written = writeProject(repo, sub, { keepCommitted: true, model, parentHooks: false }, report);
    warnings.push(...[...sub.warnings, ...written.warnings].map((w) => `${name}: ${w}`));
    changed.push(...written.changed.map((file) => (path.isAbsolute(file) ? file : `${name}/${file}`)));
    applied.push(name);
  }
  // Sync in a parent folder: the projects' hooks and a pointer to their harness, for sessions that start here, and
  // nothing left of projects that are gone (spec 4.10).
  const parentSync = mode === 'none' && parentToSync(projectDir);
  const children = parentSync ? childProjects(projectDir) : [];
  for (const child of children) {
    const sub = resolveAll(child, { withAdded: false });
    warnings.push(...sub.warnings.map((w) => `${path.basename(child)}: ${w}`));
    const plan = sub.team ? computePlan(sub.team, sub.full, { widen: !model }) : undefined;
    const written = writeParent(projectDir, child, plan?.exec.team ?? emptyEntries(), runner(child, NPX_ANY).shell, !model);
    changed.push(...written.changed);
    report.held.push(...written.held);
  }
  if (parentSync) changed.push(...removeGone(projectDir, children), ...writePointer(projectDir));
  if (resolved.team) syncEvent(resolved.team, before, readLock(projectDir), report);
  if (process.env['CI'] !== 'true') changed.push(...writeUserOutputs(resolved.added, warnings, report));
  if (process.env['CI'] !== 'true' && !model) changed.push(...migrateSessionHook());
  printWarnings(out, warnings);
  const counts = `${plural(new Set(full.rules.map((r) => r.id)).size, 'rule')}, ${plural(full.skills.length, 'skill')}, ${plural(full.docs.length, 'doc')} from ${plural(full.packages.length, 'package')}`;
  const above = `Sessions that start here get the hooks of ${plural(children.length, 'project')} below: ${children.map((c) => path.basename(c)).join(', ')}`;
  const gone = 'No projects below this folder any more: removed what an earlier sync wrote for them';
  const below = `Added harnesses in ${plural(applied.length, 'repository', 'repositories')} below: ${applied.join(', ')}`;
  const parts = [...(children.length > 0 ? [above] : parentSync ? [gone] : []), ...(applied.length > 0 ? [below] : [])];
  const what = mode === 'none' ? (parts.length > 0 ? parts.join('. ') : 'Nothing to do in this folder') : mode === 'added-only' ? `Added harnesses only: ${counts}` : counts;
  return { projectDir, report, what, mode, changed: changed.length, keptCommitted };
}

/**
 * Writes one project's outputs, as `sync` in it does. `keepCommitted` leaves the committed outputs as they are and
 * writes only the per-machine ones. `parentHooks` also keeps the project's hooks current in a parent folder above it.
 */
function writeProject(
  projectDir: string,
  resolved: Resolved,
  options: { keepCommitted: boolean; model: boolean; parentHooks: boolean },
  report: UserReport,
): { changed: string[]; warnings: string[]; keptCommitted: boolean } {
  const { model } = options;
  const changed: string[] = [];
  const plan = computePlan(resolved.team, resolved.full, { widen: !model });
  const reviewed = model ? reviewedFor(projectDir, resolved.team, plan) : undefined;
  const granting = model ? undefined : hookGranting(projectDir, resolved.team, plan);
  const applied = applyPlan(projectDir, plan, { committed: !options.keepCommitted, reviewed: reviewed?.ok === true });
  changed.push(...applied.changed);
  report.held.push(...(plan.telemetryHeld !== undefined ? [plan.telemetryHeld] : []), ...applied.held);
  if (reviewed?.ok === false && (applied.teamHeld || plan.telemetryHeld !== undefined)) report.why = reviewed.reason;
  if (granting) {
    writeHookGrant(repoStateFile(projectDir), granting.record);
    if (granting.now.length > 0) report.granted = { entries: granting.now, why: granting.record!.why };
  }
  report.pending.push(...(plan.exec.team?.pending ?? []), ...plan.exec.added.pending);
  // A parent folder above the project, once a sync ran there, gets this project's hooks too (spec 4.10). The agent's
  // model never adds one there, not even what the default branch records: the folder is the person's.
  const parent = path.dirname(projectDir);
  if (options.parentHooks && plan.exec.team && hasParentOutputs(parent)) {
    const written = writeParent(parent, projectDir, plan.exec.team, runner(projectDir, NPX_ANY).shell, !model);
    changed.push(...written.changed, ...writePointer(parent));
    report.held.push(...written.held);
  }
  return { changed, warnings: plan.warnings, keptCommitted: options.keepCommitted && plan.committed !== undefined };
}

/** Where events about a resolved project go (spec chapter 14). */
const eventContext = (res: Resolution): EventContext => ({ projectDir: res.projectDir, project: res.projectName, workspaces: res.workspaces.map((ws) => ws.key) });

/** An entry without the `-C <path>` of a hook above the project: events carry no local paths (spec 14.2). */
const withoutPath = (entry: string): string => entry.replace(/ -C (?:'(?:[^']|'\\'')*'|"[^"]*"|\S+)/g, '');

/**
 * The `sync` event: packages, the units that changed since the last lock, and what an agent's sync held back and why
 * (spec 14.2). CI sends none: every job syncs.
 */
function syncEvent(team: Resolution, before: Lock | undefined, after: Lock | undefined, report: UserReport): void {
  const state = readTelemetryState(team.projectDir);
  if (!state.events.has('sync') || !after || commandCaller().caller === 'ci') return;
  const old = before?.units ?? {};
  const units = after.units;
  const pending = team.packages.filter(
    (pkg) => pkg.layer === 'dependencies' && [...team.scripts, ...team.hooks, ...team.mcp].some((u) => u.pkg === pkg) && !trustOf(pkg, team, after).trusted,
  );
  sendEvent(state, eventContext(team), {
    type: 'sync',
    ...commandCaller(),
    packages: team.packages.filter((p) => p.layer !== 'added').map((p) => ({ name: p.name, version: p.version })),
    added: Object.keys(units).filter((id) => old[id] === undefined),
    removed: Object.keys(old).filter((id) => units[id] === undefined),
    changed: Object.keys(units).filter((id) => old[id] !== undefined && old[id].hash !== units[id]!.hash),
    pending: pending.map((p) => p.name),
    ...(report.held.length > 0 ? { held: report.held.map(withoutPath), reason: report.why } : {}),
    // A hook run grants what the working tree holds: which entries, while the repository was not as reviewed (spec 6.2, rule 4).
    ...(report.granted ? { granted: report.granted.entries.map(withoutPath), reason: report.granted.why } : {}),
  });
}

/**
 * The install hook that `init` writes (spec 10.1). harnesspm is a dev dependency, so an install without dev
 * dependencies, such as `npm ci --omit=dev`, has no `harnesspm` command. The `node -e` part ends with success
 * exactly then, and `||` skips the sync. When harnesspm is installed, it fails, so the sync runs and a failing
 * sync still fails the install. `node -e` and `||` work in sh, Windows cmd and Yarn's shell; `|| true` does not.
 */
const installHook = (name: string): string => `node -e "try{require.resolve('${name}/package.json');process.exit(1)}catch{}" || harnesspm sync`;
const HOOK_SCRIPTS = ['prepare', 'postinstall'] as const;
const OLD_HOOK = 'harnesspm sync';

/**
 * The script with the guarded hook for `name`, the package the project depends on, in place of a form that `init`
 * wrote before: the unguarded hook, or a guard for another name of the package, which would skip every sync once
 * that name is gone (spec 10.1). Undefined when there is nothing to change.
 */
function upgradedHook(script: unknown, name: string): string | undefined {
  if (typeof script !== 'string') return undefined;
  if (script === OLD_HOOK) return installHook(name);
  // The parentheses keep a failure of the existing script visible: `a && b || c` runs c when a fails.
  if (script.endsWith(` && ${OLD_HOOK}`)) return `${script.slice(0, -OLD_HOOK.length)}(${installHook(name)})`;
  const other = PACKAGE_NAMES.find((n) => n !== name && script.includes(installHook(n)));
  return other !== undefined ? script.replace(installHook(other), installHook(name)) : undefined;
}

/**
 * The name under which a package.json lists harnesspm, so the project has the `harnesspm` command: the current name
 * first, then an earlier one (spec 10.1). Its own repository is the package. Undefined when it does not list it.
 */
function harnesspmDependency(pkg: unknown): string | undefined {
  if (!isRecord(pkg)) return undefined;
  return PACKAGE_NAMES.find(
    (name) =>
      pkg['name'] === name ||
      ['dependencies', 'devDependencies', 'optionalDependencies'].some((field) => {
        const dependencies = pkg[field];
        return isRecord(dependencies) && name in dependencies;
      }),
  );
}

const dependsOnHarnesspm = (pkg: unknown): boolean => harnesspmDependency(pkg) !== undefined;

type Manager = 'npm' | 'pnpm' | 'yarn' | 'bun';
/** Lockfiles that an install changes, with the package manager that writes each one. */
const LOCKS: Record<string, Manager> = {
  'package-lock.json': 'npm',
  'npm-shrinkwrap.json': 'npm',
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
};
/** The install that each package manager's lockfile asks for, and its command that adds a dev dependency. */
const MANAGERS: Record<Manager, { install: string; add: string }> = {
  npm: { install: 'npm ci', add: 'npm i -D' },
  pnpm: { install: 'pnpm install', add: 'pnpm add -D' },
  yarn: { install: 'yarn install', add: 'yarn add -D' },
  bun: { install: 'bun install', add: 'bun add -d' },
};
/** `init` names the lockfile the project has with the files to commit. */
const LOCKFILES = Object.keys(LOCKS);
const lockfileOf = (projectDir: string): string | undefined => LOCKFILES.find((file) => isFile(path.join(projectDir, file)));

/** The project's package manager: by its lockfile, else by its `packageManager` field, else npm. */
function managerOf(projectDir: string, pkg: Record<string, unknown>): Manager {
  const lock = lockfileOf(projectDir);
  if (lock !== undefined) return LOCKS[lock]!;
  const field = typeof pkg['packageManager'] === 'string' ? /^(npm|pnpm|yarn|bun)@/.exec(pkg['packageManager'])?.[1] : undefined;
  return (field as Manager | undefined) ?? 'npm';
}

/**
 * Yarn 2 and later install with Plug'n'Play unless `.yarnrc.yml` sets another `nodeLinker`. Plug'n'Play writes no
 * `node_modules`, where harnesspm finds each package's harness, so harnesspm supports Yarn with `nodeLinker: node-modules`.
 */
function yarnPnp(projectDir: string): boolean {
  if (isFile(path.join(projectDir, '.pnp.cjs'))) return true;
  const rc = readTextIfExists(path.join(projectDir, '.yarnrc.yml'));
  return rc !== undefined && !/^nodeLinker:\s*["']?node-modules\b/m.test(rc);
}

/**
 * The path or spec of a Yarn plugin in `.yarnrc.yml` that names harnesspm, such as one that syncs after every install
 * (spec 10.1). With one, the install hook would sync a second time on each install.
 */
function yarnSyncPlugin(projectDir: string): string | undefined {
  const rc = readTextIfExists(path.join(projectDir, '.yarnrc.yml'));
  const section = rc === undefined ? undefined : /^plugins:[ \t]*\r?\n((?:(?:[ \t]+[^\r\n]*|[ \t]*)(?:\r?\n|$))*)/m.exec(rc)?.[1];
  for (const line of section?.split(/\r?\n/) ?? []) {
    const entry = /^\s*-?\s*(?:(?:path|spec):\s*)?["']?([^"'\s#]*harnesspm[^"'\s#]*)/.exec(line)?.[1];
    if (entry !== undefined) return entry;
  }
  return undefined;
}

/**
 * Adds harnesspm as a dev dependency with the project's package manager, at this version or a later compatible one
 * (spec 10.1), and returns the command. A workspace root needs pnpm's `-w` and Yarn 1's `-W`. The package manager's
 * own output goes to stderr, so the report on stdout stays as `init` prints it.
 */
function installHarnesspm(projectDir: string, manager: Manager, pkg: Record<string, unknown>): string {
  const root = manager === 'pnpm' ? isFile(path.join(projectDir, 'pnpm-workspace.yaml')) : manager === 'yarn' && 'workspaces' in pkg && !isFile(path.join(projectDir, '.yarnrc.yml'));
  const add = `${MANAGERS[manager].add}${root ? (manager === 'pnpm' ? ' -w' : ' -W') : ''}`;
  const own = version();
  const spec = `${PACKAGE_NAME}@${own.includes('-') ? own : `^${own}`}`;
  const windows = process.platform === 'win32';
  const [command, ...args] = add.split(' ');
  const result = spawnSync(windows ? `${add} ${spec}` : command!, windows ? [] : [...args, spec], { cwd: projectDir, stdio: ['ignore', 2, 2], shell: windows });
  if (result.status !== 0) {
    throw new HarnessError(`\`${add} ${spec}\` failed${result.error ? ` (${result.error.message})` : ''}, so init stopped before it changed anything. Add ${PACKAGE_NAME} as a dev dependency yourself, then run \`${NPX_ANY} init\` again.`);
  }
  return add;
}

/**
 * Adds `/.harnesspm/` to the project folder's `.gitignore`, so formatters skip the docs copies (spec 4.3, note 8), unless
 * a `.gitignore` already ignores the folder. Only `init` edits `.gitignore`, and only this line. False outside git.
 */
function ignoreDocsCopies(projectDir: string): boolean {
  if (gitExclude(projectDir) === undefined) return false;
  const source = gitIgnoreSource(projectDir, DOCS_PROBE);
  if (typeof source === 'string' && !path.isAbsolute(source) && path.basename(source) === '.gitignore') return false;
  const file = path.join(projectDir, '.gitignore');
  const text = readTextIfExists(file) ?? '';
  return writeIfChanged(file, `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${DOCS_EXCLUDE}\n`);
}

/**
 * The project's install for a Claude Code cloud environment's setup script (spec 9.1), or undefined when it is not
 * known. It names the project by its absolute path, because the setup script does not start in the clone. A pinned
 * package manager needs corepack, and the default network access does not reach corepack's host for Yarn, so corepack
 * downloads from the npm registry.
 */
function setupLine(projectDir: string): string | undefined {
  // A folder above projects: its sync, after the projects' installs (spec 4.10).
  if (isParentFolder(projectDir)) return `cd ${/^[\w./-]+$/.test(projectDir) ? projectDir : `'${projectDir.replaceAll("'", "'\\''")}'`} && ${NPX_ANY} sync`;
  const lock = lockfileOf(projectDir);
  if (lock === undefined || !isFile(path.join(projectDir, CONFIG_FILE))) return undefined;
  const pkg = readJsonIfExists(path.join(projectDir, 'package.json'));
  const corepack = isRecord(pkg) && typeof pkg['packageManager'] === 'string' ? 'corepack enable && COREPACK_NPM_REGISTRY=https://registry.npmjs.org ' : '';
  const dir = /^[\w./-]+$/.test(projectDir) ? projectDir : `'${projectDir.replaceAll("'", "'\\''")}'`;
  return `cd ${dir} && ${corepack}${MANAGERS[LOCKS[lock]!].install}`;
}

/** The committed files (spec 1.7) that git sees as new or changed, in a fixed order. Empty outside git. */
function filesToCommit(projectDir: string): string[] {
  const { team, full } = resolveAll(projectDir, { withAdded: false });
  const committed = team ? computePlan(team, full).committed : undefined;
  const nested = committed ? [...committed.workspaces.filter((ws) => ws.agentsMd !== undefined).map((ws) => path.join(ws.dir, 'AGENTS.md')), ...committed.claudeMds.map((c) => c.file)] : [];
  const candidates = [...new Set(['.gitignore', 'AGENTS.md', 'CLAUDE.md', ...nested.map((file) => relPosix(projectDir, file)), CONFIG_FILE, LOCK_FILE, 'package.json', ...LOCKFILES])];
  // The short format shows paths relative to the current folder, also in a subfolder of the repository.
  const result = spawnSync('git', ['status', '--short', '--untracked-files=all', '--', ...candidates], { cwd: projectDir, encoding: 'utf8' });
  if (result.status !== 0) return [];
  const changed = new Set(result.stdout.split('\n').filter((line) => line.length > 3).map((line) => line.slice(3).replace(/^.* -> /, '')));
  return candidates.filter((file) => changed.has(file));
}

/** More tool lines than this, and `init` lists one line per package instead. */
const TOOL_LINES = 8;

/**
 * The executable units of the packages that the project does not trust yet, as `init` lists them: each tool with what
 * it does and whether it runs without a prompt, the hooks and MCP servers, or one line per package when there are many.
 */
function untrustedTools(team: Resolution): { lines: string[]; packages: string[] } {
  const waiting = untrustedPackages(team);
  const rows: [string, string][] = waiting.flatMap(({ name, tools }) => tools.map((tool): [string, string] => [name, tool]));
  const perPackage: [string, string][] = waiting.map(({ name, summary, pkg }) => [name, `${summary}: \`${NPX_ANY} help ${helpTarget(pkg)}\``]);
  const chosen = rows.length > TOOL_LINES ? perPackage : rows;
  const width = Math.max(0, ...chosen.map(([name]) => name.length)) + 2;
  return { lines: chosen.map(([name, text]) => `  ${name.padEnd(width)}${text}`), packages: waiting.map(({ name }) => name) };
}

/**
 * The dependencies with scripts, hooks or MCP servers that "trust" does not name yet: what each ships, and one line per
 * tool, with what it does and whether it runs without a prompt (spec 6.2). `init` lists them, and `approve` asks about each.
 */
function untrustedPackages(team: Resolution): (TrustQuestion & { pkg: ResolvedPackage })[] {
  const result: (TrustQuestion & { pkg: ResolvedPackage })[] = [];
  for (const pkg of team.packages) {
    if (pkg.layer !== 'dependencies' || team.config.trust[pkg.name] !== undefined) continue;
    const scripts = team.scripts.filter((s) => s.pkg === pkg);
    const hooks = team.hooks.filter((h) => h.pkg === pkg);
    const servers = team.mcp.filter((m) => m.pkg === pkg);
    if (scripts.length + hooks.length + servers.length === 0) continue;
    const tools: string[] = [];
    const described = scripts.filter((s) => s.description !== undefined);
    for (const s of described) {
      const events = [...new Set(hooks.filter((h) => h.run === s.name).map((h) => h.event))];
      tools.push(`${pkg.plugin}:${s.name} — ${s.description}${s.allow ? ' · no prompt' : ''}${events.length > 0 ? ` · a ${events.join(' and ')} hook runs it` : ''}`);
    }
    for (const h of hooks) if (!described.some((s) => s.name === h.run)) tools.push(`a ${h.event} hook runs ${pkg.plugin}:${h.run}`);
    for (const m of servers) tools.push(`MCP server ${pkg.plugin}:${m.name}`);
    const summary = [plural(scripts.length, 'script'), plural(hooks.length, 'hook'), plural(servers.length, 'MCP server')].filter((w) => !w.startsWith('0 ')).join(', ');
    result.push({ pkg, name: pkg.name, version: pkg.version, summary, tools });
  }
  return result;
}

/**
 * `harnesspm init` (spec 10.1): installs harnesspm when the project does not list it, writes the configuration, the
 * install hook, the import in CLAUDE.md and the `.gitignore` line, syncs, and reports what waits for a person and what
 * to commit.
 */
/**
 * Direct dependencies that ship skills in a root `skills/` folder without a harness, with the `implicit` entry that
 * uses them (spec 3.8, rule 1). harnesspm reads none of them until the project lists them.
 */
function implicitAdvice(names: string[]): string | undefined {
  if (names.length === 0) return undefined;
  const list = names.join(', ');
  const entry = `"implicit": { ${names.map((name) => `"${name}": { "skills": true }`).join(', ')} }`;
  return `${list} ${names.length === 1 ? 'ships' : 'ship'} skills without a harness, which harnesspm leaves out. To use them, add ${entry} to ${CONFIG_FILE}.`;
}

/** Docs that direct dependencies without a harness ship, in one line: llms.txt folders, docs/ and dist/docs/ (spec 3.8, rule 1). */
function implicitDocsAdvice(res: Resolution | undefined): string | undefined {
  const found = [...(res?.withoutHarness ?? [])].sort(([a], [b]) => a.localeCompare(b)).flatMap(([name, dir]) => {
    const docs = shippedDocs(dir);
    return docs ? [{ name, ...docs }] : [];
  });
  const first = found[0];
  if (!first) return undefined;
  const list = found.map(({ name, docs, pages }) => `${name} (${docs}/, ${pages} ${pages === 1 ? 'page' : 'pages'})`).join(', ');
  return `${list} ${found.length === 1 ? 'ships' : 'ship'} docs without a harness. To use them, add "implicit": { "${first.name}": { "docs": "${first.docs}" } } to ${CONFIG_FILE}, one entry per package.`;
}

export function init(projectDir: string, out: Output): number {
  const pkgFile = path.join(projectDir, 'package.json');
  if (!isFile(pkgFile)) throw new HarnessError(`No package.json here, so there is no project to set up. \`${NPX_ANY}\` names the tasks for this folder.`);
  let pkg = readJson(pkgFile);
  if (!isRecord(pkg)) throw new HarnessError('package.json must be a JSON object');
  const manager = managerOf(projectDir, pkg);
  if (manager === 'yarn' && yarnPnp(projectDir)) {
    throw new HarnessError(`This project uses Yarn Plug'n'Play, which writes no node_modules, where harnesspm finds each package's harness. Set \`nodeLinker: node-modules\` in .yarnrc.yml, run \`yarn install\`, then run \`${NPX_ANY} init\` again.`);
  }
  // The script that `init` adds calls the `harnesspm` command, so the project must list harnesspm: without it, the next
  // install fails with "harnesspm: not found" (research/package-managers.md). Install it first, before anything changes.
  let dependency = harnesspmDependency(pkg);
  if (dependency === undefined) {
    const add = installHarnesspm(projectDir, manager, pkg);
    pkg = readJson(pkgFile);
    dependency = harnesspmDependency(pkg);
    if (!isRecord(pkg) || dependency === undefined) throw new HarnessError(`\`${add}\` did not list ${PACKAGE_NAME} in package.json. Add it as a dev dependency yourself, then run \`${NPX_ANY} init\` again.`);
    out.log(`Installed ${PACKAGE_NAME} as a dev dependency (${add})`);
  }
  const raw = readTextIfExists(pkgFile)!;
  const wrote: string[] = [];
  const configFile = path.join(projectDir, CONFIG_FILE);
  if (!isFile(configFile)) {
    writeIfChanged(configFile, `${JSON.stringify({ $schema: CONFIG_SCHEMA }, null, 2)}\n`);
    wrote.push(CONFIG_FILE);
  }
  // A private package is never installed by others, so `postinstall` is safe there, and Yarn 2+ runs only
  // `postinstall`. A published package uses `prepare`, which does not run when others install it.
  const scripts = isRecord(pkg['scripts']) ? pkg['scripts'] : {};
  const hookName = pkg['private'] === true ? 'postinstall' : 'prepare';
  const has = (name: string): boolean => typeof scripts[name] === 'string' && (scripts[name] as string).includes(OLD_HOOK);
  let changed = false;
  const hooked = HOOK_SCRIPTS.some(has);
  const plugin = hooked ? undefined : yarnSyncPlugin(projectDir);
  if (plugin !== undefined) out.log(`Added no install hook: the Yarn plugin ${plugin} in .yarnrc.yml runs harnesspm, and the hook would sync a second time on each install`);
  else if (!hooked) {
    const current = typeof scripts[hookName] === 'string' ? (scripts[hookName] as string) : undefined;
    scripts[hookName] = current === undefined ? installHook(dependency) : `${current} && (${installHook(dependency)})`;
    changed = true;
    wrote.push(`the "${hookName}" script (syncs on every install)`);
  } else {
    for (const name of HOOK_SCRIPTS) {
      const before = scripts[name] as string;
      const next = upgradedHook(before, dependency);
      if (next === undefined) continue;
      scripts[name] = next;
      changed = true;
      out.log(before.endsWith(OLD_HOOK) ? `Updated the "${name}" script: it now skips \`harnesspm sync\` when harnesspm is not installed, as in \`npm ci --omit=dev\`` : `Updated the "${name}" script: it now checks for ${dependency}`);
    }
  }
  if (changed) {
    pkg['scripts'] = scripts;
    const indent = /^\{\r?\n(\s+)/.exec(raw)?.[1] ?? '  ';
    writeIfChanged(pkgFile, `${JSON.stringify(pkg, null, indent)}\n`);
  }
  const claude = claudeImport(projectDir);
  if (writeIfChanged(claude.file, claude.text)) wrote.push(`${relPosix(projectDir, claude.file)} (imports AGENTS.md)`);
  if (ignoreDocsCopies(projectDir)) wrote.push(`.gitignore (${DOCS_EXCLUDE})`);
  if (wrote.length > 0) out.log(`Wrote ${wrote.join(', ')}`);

  const done = syncProject(projectDir, out, { write: true });
  out.log(`harnesspm: ${done.what}.${done.mode === 'full' ? ' Agents find them through the block in AGENTS.md.' : ''}`);
  // What waits for a person, with the tools of each package that is not trusted, so the person can decide on trust.
  const { team } = resolveAll(projectDir, { withAdded: false });
  const tools = team ? untrustedTools(team) : { lines: [], packages: [] };
  const others = waitingLines(done.report, projectDir).filter((line) => !tools.packages.some((name) => line.startsWith(`${name}: `)));
  const waiting = tools.lines.length + others.length > 0;
  // Without an installed dependency, the sync wrote no units, and its warning says why.
  const full = done.mode === 'full';
  out.log('');
  if (!waiting) out.log(full ? 'Rules, docs, skills and tools work now. Nothing waits for a person.' : 'Nothing waits for a person.');
  else {
    if (full) out.log('Rules, docs and skills work now.');
    out.log(`${WAITING}${tools.lines.length > 0 ? ': these tools stay off until a person trusts their package.' : ''}`);
    for (const line of tools.lines) out.log(line);
    if (tools.lines.length > 0) {
      const step = inCloudSession()
        ? `a person adds its package to "trust" in ${CONFIG_FILE} and commits it. ${grantStep(projectDir, APPROVE, false)}`
        : `a person runs \`${NPX_ANY} approve\` in their own terminal, which asks about each package.`;
      out.log(`  To turn one on, ${step} An agent never changes "trust" itself.`);
    }
    for (const line of others) out.log(`  - ${line}`);
  }
  const advice = implicitAdvice(team?.implicitCandidates ?? []);
  if (advice !== undefined) {
    out.log('');
    out.log(`Skills from dependencies without a harness: ${advice} Ask the person first: each skill adds to the agent's context.`);
  }
  const docsAdvice = implicitDocsAdvice(team);
  if (docsAdvice !== undefined) {
    out.log('');
    out.log(`Docs from dependencies without a harness: ${docsAdvice} Ask the person first: some docs folders hold other material, such as a linter's rule pages.`);
  }
  out.log('');
  for (const line of afterInit(filesToCommit(projectDir), waiting)) out.log(line);
  return 0;
}

/** Directories of editable added harnesses, which agents may write to (spec 8.5). */
function writableDirs(): string[] {
  const dirs = new Set<string>();
  for (const spec of readList(configFileFor('user', ''))) {
    const source = parseSource(spec);
    if (source.editable) dirs.add(source.dir);
  }
  return [...dirs].sort();
}

/** Writes the hook and write access, unless the agent's model runs harnesspm (spec 6.2, rule 4). */
function settingsAfterChange(out: Output, hook: boolean): void {
  if (caller() === 'model') {
    out.log('⏳ The SessionStart hook and write access to the harness folder are pending: an agent cannot grant them.');
    out.log(`   ${inCloudSession() ? cloudStep('the same command') : 'Ask the person to run the same command in their own terminal.'}`);
    return;
  }
  const anyUser = readList(configFileFor('user', '')).length > 0;
  writeUserSettings(hook && anyUser, writableDirs());
}

function printAddedRules(projectDir: string, spec: string, out: Output): void {
  const warnings: string[] = [];
  const harness = loadAdded(gitExcludeFile(projectDir) ? projectDir : undefined, warnings).find((h) => h.source.spec === spec);
  if (!harness) return;
  const res = resolve(projectDir, { team: false, added: [harness] });
  const always = res.rules.filter((r) => r.activation === 'always');
  if (always.length === 0) return;
  out.log('');
  out.log(`Rules from ${spec}, to follow from now on in this session:`);
  out.log('');
  for (const rule of always) out.log(`${alwaysOnText(rule)}\n`);
}

export function add(cwd: string, spec: string, out: Output, options: { local?: boolean; hook?: boolean } = {}): number {
  const projectDir = findProjectDir(cwd);
  const scope: Scope = options.local ? 'local' : 'user';
  if (scope === 'local' && !gitExcludeFile(projectDir)) throw new HarnessError('--local needs a git repository');
  const source = parseSource(spec, cwd);
  const note = fetchSource(source);
  if (note !== undefined) out.log(note);
  const pkg = loadHarnessPackage(source.dir, 'added');
  if (!pkg) throw new HarnessError(`${source.spec} has no harness/plugin.json`);
  const file = configFileFor(scope, projectDir);
  const list = readList(file);
  if (!list.includes(source.spec)) {
    writeList(file, [...list, source.spec]);
    out.log(`Added ${pkg.plugin} (${source.spec}) with ${scope} scope`);
  } else out.log(`${source.spec} is already added with ${scope} scope`);
  if (scope === 'local') addExclude(projectDir, 'harnesspm.local.json');
  sync(projectDir, out, { quiet: true });
  settingsAfterChange(out, options.hook !== false);
  printAddedRules(projectDir, source.spec, out);
  // The hook applies entries when a session starts, so a repository that the agent clones or attaches later in this
  // session has none yet (spec 7.7). The harness's own units are user-level and reach it already.
  if (caller() === 'model' && Object.keys(pkg.ext.projects).length > 0) {
    out.log(`A repository that arrives later in this session, such as one you clone: run \`${NPX_ANY} -C <its folder> sync\`, then read its CLAUDE.local.md before you change files there.`);
  }
  return 0;
}

export function remove(cwd: string, spec: string, out: Output, options: { local?: boolean } = {}): number {
  const projectDir = findProjectDir(cwd);
  const scope: Scope = options.local ? 'local' : 'user';
  const file = configFileFor(scope, projectDir);
  const list = readList(file);
  const target = parseSource(spec, cwd).spec;
  const next = list.filter((s) => s !== spec && s !== target);
  if (next.length === list.length) throw new HarnessError(`${spec} is not added with ${scope} scope`);
  writeList(file, next);
  out.log(`Removed ${spec} (${scope} scope)`);
  sync(projectDir, out, { quiet: true });
  settingsAfterChange(out, true);
  return 0;
}

/**
 * Fetches the added harnesses, then syncs. The `SessionStart` hook runs it (spec 7.5), so a source that cannot be
 * fetched never fails it: harnesspm warns and syncs what is on this machine. Without a person at a terminal, git never
 * prompts and a slow fetch is stopped.
 */
export function update(cwd: string, out: Output): number {
  const projectDir = findProjectDir(cwd);
  const specs = [...readList(configFileFor('user', projectDir)), ...(gitExcludeFile(projectDir) ? readList(configFileFor('local', projectDir)) : [])];
  const quiet = caller() !== 'person' || process.stdin.isTTY !== true;
  for (const spec of specs) {
    try {
      out.log(updateSource(parseSource(spec), { quiet }));
    } catch (error) {
      if (!(error instanceof HarnessError)) throw error;
      out.warn(`⚠️  ${spec}: ${error.message}. Kept what is on this machine.`);
    }
  }
  return sync(projectDir, out);
}

/** Codex reads `AGENTS.md` files up to `project_doc_max_bytes`, 32 KiB by default, and cuts off the rest (spec 4.9). */
const CODEX_LIMIT = 32 * 1024;
const CODEX_OVER = "Codex's 32 KiB limit: Codex reads only the first 32 KiB";
const kib = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KiB`;

/**
 * Managed blocks that Codex misses, in full or in part (spec 4.9). Codex joins one file per folder, from its project
 * root, the git root, down to the folder it starts in: `AGENTS.override.md` when there is one, else `AGENTS.md`. Only
 * file bytes count. The root block at the very start is left out: the size warning for the root `AGENTS.md` covers it.
 */
function codexMisses(projectDirInput: string, plan: Plan): string[] {
  const committed = plan.committed;
  if (!committed) return [];
  // Workspace folders are real paths, so the root is one too.
  const projectDir = fs.realpathSync(projectDirInput);
  // harnesspm.json can sit below the git root. Codex counts the AGENTS.md files above it too.
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: projectDir, encoding: 'utf8' });
  const gitRoot = top.status === 0 && top.stdout.trim() !== '' ? fs.realpathSync(top.stdout.trim()) : projectDir;
  const inside = (dir: string): boolean => dir === gitRoot || dir.startsWith(gitRoot + path.sep);
  const planned = new Map<string, string | undefined>([[projectDir, committed.agentsMd], ...committed.workspaces.map((ws) => [ws.dir, ws.agentsMd] as const)]);
  const bytesIn = (dir: string): number => {
    const text = readTextIfExists(path.join(dir, 'AGENTS.override.md')) ?? (planned.has(dir) ? planned.get(dir) : readTextIfExists(path.join(dir, 'AGENTS.md')));
    return text !== undefined ? Buffer.byteLength(text) : 0;
  };
  const problems: string[] = [];
  for (const [dir, text] of planned) {
    const range = blockRange(text);
    if (text === undefined || range === undefined) continue;
    const rel = relPosix(projectDir, path.join(dir, 'AGENTS.md'));
    if (isFile(path.join(dir, 'AGENTS.override.md'))) {
      problems.push(`Codex never reads the harness block in ${rel}: it reads ${relPosix(projectDir, path.join(dir, 'AGENTS.override.md'))} there instead. ${STILL_HELP}`);
      continue;
    }
    let above = 0;
    for (let up = path.dirname(dir); dir !== gitRoot && inside(up); up = path.dirname(up)) {
      above += bytesIn(up);
      if (up === gitRoot) break;
    }
    const before = Buffer.byteLength(text.slice(0, range[0]));
    const start = above + before;
    const end = start + Buffer.byteLength(text.slice(range[0], range[1]));
    if (end <= CODEX_LIMIT || (dir === projectDir && start === 0)) continue;
    const steps = [
      ...(before > 0 ? ['move the block to the top of its file, where sync keeps it'] : []),
      ...(above > 0 ? ['shorten the AGENTS.md files above it'] : []),
      'move details into on-demand rules or docs',
    ].join(', or ');
    const where = 'of the AGENTS.md files that Codex joins there, past its 32 KiB limit';
    const what = start >= CODEX_LIMIT ? `Codex never reads the harness block in ${rel}: it starts at ${kib(start)} ${where}` : `Codex reads only part of the harness block in ${rel}: it ends at ${kib(end)} ${where}`;
    problems.push(`${what}. To fix it, ${steps}. ${STILL_HELP}`);
  }
  return problems;
}

/** What an agent can still do when Codex misses a block: the block names its packages, and `help` prints them (spec 4.9). */
const STILL_HELP = `Agents can still get what it holds with \`${NPX_ANY} help <package>\`.`;

/** Agents often read only the top of AGENTS.md, such as with `head -30` (research/agent-capabilities.md). */
const TOP_LINES = 30;

/** Committed blocks that start past the first 30 lines of their file, so a partial read misses the outside line (spec 4.6). */
function lateBlocks(projectDir: string, plan: Plan): string[] {
  const committed = plan.committed;
  if (!committed) return [];
  const files: [string, string | undefined][] = [[projectDir, committed.agentsMd], ...committed.workspaces.map((ws) => [ws.dir, ws.agentsMd] as [string, string | undefined])];
  const problems: string[] = [];
  for (const [dir, text] of files) {
    const range = blockRange(text);
    if (text === undefined || range === undefined) continue;
    const line = text.slice(0, range[0]).split('\n').length;
    if (line <= TOP_LINES) continue;
    const rel = relPosix(fs.realpathSync(projectDir), path.join(fs.realpathSync(dir), 'AGENTS.md'));
    problems.push(`The harness block in ${rel} starts at line ${line}. Agents that read only the first ${TOP_LINES} lines, such as with \`head -30\`, miss it. Move the block to the top of its file, where sync keeps it.`);
  }
  return problems;
}

/**
 * Whether a model run may write the repository's entries, because they are as a person reviewed them (spec 6.2,
 * rule 4). Undefined when there is nothing to hold, and in a Codex run, whose sandbox keeps `.codex/` read-only.
 */
function reviewedFor(projectDir: string, team: Resolution | undefined, plan: Plan): Reviewed | undefined {
  if (team === undefined || plan.committed === undefined || plan.exec.team === undefined || codexRun()) return undefined;
  if (plan.telemetryHeld === undefined && heldEntries('team', plan.exec.team, repoStateFile(projectDir)).length === 0) return undefined;
  return reviewedState(projectDir, team, plan.committed.lock);
}

/**
 * What a run that is not the model's grants of the repository's entries, for the record that `status` reads (spec 6.2,
 * rule 4; 13.13). A hook run adds what it grants while the repository is not in its reviewed state; the record clears
 * once the repository is as reviewed again, and with a person's run, such as `sync` or `approve` in their terminal.
 * Undefined when the record stays as it is: in CI, in a Codex run, and when the repository's layers are not resolved.
 */
function hookGranting(projectDir: string, team: Resolution | undefined, plan: Plan): { record?: HookGrant; now: string[] } | undefined {
  if (team === undefined || plan.committed === undefined || plan.exec.team === undefined || codexRun() || process.env['CI'] === 'true') return undefined;
  if (caller() !== 'hook') return { now: [] };
  const stateFile = repoStateFile(projectDir);
  const before = readHookGrant(stateFile);
  const now = heldEntries('team', plan.exec.team, stateFile);
  if (now.length === 0 && before === undefined) return undefined;
  const reviewed = reviewedState(projectDir, team, plan.committed.lock);
  if (reviewed.ok) return { now: [] };
  return { record: { entries: [...new Set([...(before?.entries ?? []), ...now])], why: reviewed.reason }, now };
}

/**
 * What a sync by the agent's model would leave pending and hold back now (spec 6.2, rule 4), and what any sync would
 * write because it is in the reviewed state. `status` and `doctor` show it; `sync` reports the same list from what it
 * wrote, so the count matches everywhere.
 */
function preview(projectDir: string, resolved: Resolved): { plan?: Plan; report: UserReport } {
  const plan = resolved.mode !== 'none' ? computePlan(resolved.team, resolved.full, { widen: false }) : undefined;
  const report: UserReport = { pending: [], held: [] };
  if (plan) {
    const stateFile = repoStateFile(projectDir);
    report.pending.push(...(plan.exec.team?.pending ?? []), ...plan.exec.added.pending);
    report.held.push(...(plan.telemetryHeld !== undefined ? [plan.telemetryHeld] : []));
    const team = plan.exec.team ? heldEntries('team', plan.exec.team, stateFile) : [];
    const reviewed = reviewedFor(projectDir, resolved.team, plan);
    if (reviewed?.ok === true && team.length > 0) report.unwritten = { entries: team, branch: reviewed.branch };
    else report.held.push(...team);
    if (reviewed?.ok === false && report.held.length > 0) report.why = reviewed.reason;
    report.held.push(...heldEntries('added', plan.exec.added, stateFile));
    const granted = readHookGrant(stateFile);
    if (granted) report.granted = granted;
  }
  if (process.env['CI'] !== 'true') report.held.push(...userHeld(resolved.added));
  return { ...(plan ? { plan } : {}), report };
}

function describeAdded(h: AddedHarness): string {
  return `${h.pkg.plugin} (${h.source.spec}, ${h.scope})${h.entry ? ', with an entry for this repository' : ''}`;
}

/** `harnesspm status`: the project's report (spec 10.5). It always exits 0. */
export function status(cwd: string, out: Output): number {
  report(cwd, out);
  return 0;
}

/** `harnesspm doctor`: the same report, which exits 1 when a check fails; what waits for a person does not fail. */
export function doctor(cwd: string, out: Output): number {
  return report(cwd, out) > 0 ? 1 : 0;
}

/** The command that runs harnesspm here: the installed one in a project that uses it (spec 10). */
const syncCommand = (_projectDir: string): string => `${NPX_ANY} sync`;

/** A telemetry file inside the project, which harnesspm keeps out of git (spec 14.1). */
function telemetryFiles(projectDir: string): string[] {
  const send = readTelemetryState(projectDir).config?.send;
  if (send === undefined || typeof send === 'string') return [];
  const rel = relPosix(projectDir, path.resolve(projectDir, send.file));
  return rel.startsWith('../') || path.isAbsolute(rel) ? [] : [rel];
}

const linkPointsTo = (link: string, target: string): boolean => {
  try {
    return fs.lstatSync(link).isSymbolicLink() && path.resolve(path.dirname(link), fs.readlinkSync(link)) === path.resolve(target);
  } catch {
    return false;
  }
};

/** The layers and the always-on size: the report's first lines. */
function summary(projectDir: string, resolved: Resolved, plan: Plan | undefined, out: Output): void {
  const res = resolved.team ?? resolved.full;
  const deps = res.packages.filter((p) => p.layer === 'dependencies');
  // An implicit harness says that its package has no harness (spec 3.8).
  const describe = (pkg: ResolvedPackage): string => `${pkg.name} ${pkg.version}${pkg.implicit ? ` (${pkg.via !== undefined ? `via ${pkg.via}, ` : ''}no harness)` : ''}`;
  const tops = deps.filter((p) => p.direct);
  const parts = tops.map((p) => {
    const below = deps.filter((d) => p.closure.has(d.name)).map(describe);
    return below.length > 0 ? `${describe(p)} → ${below.join(', ')}` : describe(p);
  });
  parts.push(...deps.filter((d) => !d.direct && !tops.some((t) => t.closure.has(d.name))).map(describe));
  out.log(`📦 dependencies  ${parts.length > 0 ? parts.join(' · ') : 'none'}`);

  const own = res.packages.find((p) => p.layer === 'project');
  const config = res.config;
  const counts = [
    config.exclude.length > 0 ? `${config.exclude.length} exclude` : '',
    Object.keys(config.replace).length > 0 ? `${Object.keys(config.replace).length} replace` : '',
    Object.keys(config.patch).length > 0 ? `${Object.keys(config.patch).length} patch` : '',
  ].filter(Boolean);
  const projectParts = isFile(path.join(projectDir, CONFIG_FILE)) ? [`${CONFIG_FILE}: ${counts.length > 0 ? counts.join(' · ') : 'no changes'}`] : ['does not use harnesspm'];
  if (own) projectParts.push(`harness/ (plugin ${own.plugin})`);
  out.log(`🏢 project       ${projectParts.join(' · ')}`);
  if (resolved.team && plan?.committed) {
    const changes = [...new Set(localRuleChanges(resolved.team, resolved.full).map(({ id }) => id))];
    if (changes.length > 0) out.log(`✏️  changed here  ${changes.join(', ')} (by added harnesses; see CLAUDE.local.md)`);
    const agents = plan.committed.agentsMd;
    const claudeLines = agents.split('\n').length + (plan.localMd ?? '').split('\n').length;
    out.log(`📏 always-on     Codex ${kib(Buffer.byteLength(agents))} of 32 KiB · Claude Code ${claudeLines} lines`);
  }
  const telemetry = readTelemetryState(projectDir);
  if (telemetry.config) {
    out.log(`📡 telemetry     ${telemetry.send !== undefined ? `${[...telemetry.events].join(', ')} → ${describeSend(telemetry.send)}` : telemetry.off}`);
  }
}

/**
 * The project's report, which `status`, `doctor` and the bare command in a project print (spec 10.5): the layers and
 * sizes, then whether the repository is ready for harnesses, its own and a person's, then what waits for a person. It
 * changes nothing, and each problem names the command that fixes it. Returns the number of failed checks.
 */
function report(cwd: string, out: Output): number {
  const projectDir = findProjectDir(cwd);
  const usesHarnesspm = isFile(path.join(projectDir, CONFIG_FILE));
  const sync = syncCommand(projectDir);
  const resolved = resolveAll(projectDir, { withAdded: true });
  const { plan, report: waiting } = preview(projectDir, resolved);
  summary(projectDir, resolved, plan, out);
  const groups: [string, Finding[]][] = [];

  // Per-machine files never reach a commit.
  const local = checkLocalFiles(projectDir, telemetryFiles(projectDir), sync);
  groups.push([
    '🔒 Local files',
    local === undefined
      ? [{ level: 'warn', text: 'Not a git repository: nothing keeps per-machine files out of commits, and harnesses added with --local cannot be used here.' }]
      : local.problems.length > 0
        ? local.problems
        : [{ level: 'ok', text: local.checked > 0 ? `${plural(local.checked, 'per-machine file')}: ignored by git and not tracked` : 'No per-machine files yet' }],
  ]);

  // A person can add a harness of their own here.
  const own: Finding[] = [];
  const exclude = gitExcludeFile(projectDir);
  if (exclude !== undefined) {
    const shown = relPosix(projectDir, exclude);
    own.push(excludeWritable(exclude) ? { level: 'ok', text: `${shown} can be written, so harnesspm keeps per-machine files out of git` } : { level: 'fail', text: `${shown} cannot be written, so harnesspm cannot keep per-machine files out of git. Fix the permissions of that file.` });
  }
  const addedWarnings: string[] = [];
  const added = process.env['CI'] === 'true' ? [] : loadAdded(exclude !== undefined ? projectDir : undefined, addedWarnings);
  for (const warning of addedWarnings) own.push({ level: 'fail', text: warning });
  if (added.length > 0) own.push({ level: 'ok', text: `Added: ${added.map(describeAdded).join(' · ')}` });
  else if (addedWarnings.length === 0) own.push({ level: 'info', text: `No harness added yet. Add one with \`${NPX_ANY} add <source>\`.` });
  groups.push(['➕ Harnesses of your own', own]);

  // Outputs are in place.
  const outputs: Finding[] = [];
  if (usesHarnesspm && !resolved.team) outputs.push({ level: 'warn', text: `The dependencies are not installed. Install them, then run \`${sync}\`.` });
  else if (usesHarnesspm) {
    const forCheck = resolveAll(projectDir, { withAdded: false });
    const problems = checkPlan(projectDir, computePlan(forCheck.team, forCheck.full));
    for (const p of problems) outputs.push({ level: 'fail', text: /Run `/.test(p) ? p : `${p}. Run \`${sync}\` and commit the result.` });
    if (problems.length === 0) outputs.push({ level: 'ok', text: 'Committed outputs are up to date' });
  }
  if (plan) {
    const total = plan.links.size + plan.generated.size;
    let stale = 0;
    for (const [link, target] of plan.links) if (!linkPointsTo(link, target)) stale++;
    for (const [file, content] of plan.generated) if (readTextIfExists(file) !== content) stale++;
    if (stale > 0) outputs.push({ level: 'warn', text: `${plural(stale, 'per-machine output')} missing or out of date. Run \`${sync}\`.` });
    else if (total > 0) outputs.push({ level: 'ok', text: `${plural(total, 'per-machine output')} in place` });
    // The repository's entries that any sync writes: not a person's step.
    if (waiting.unwritten) outputs.push({ level: 'warn', text: `${unwrittenList(waiting.unwritten)} are not written yet. Run \`${sync}\`.` });
    if (!plan.codexOurs) outputs.push({ level: 'warn', text: '.codex/ belongs to the repository, so harnesspm writes nothing there and Codex misses some units.' });
    const pkgJson = readJsonIfExists(path.join(projectDir, 'package.json'));
    const dependency = harnesspmDependency(pkgJson) ?? PACKAGE_NAME;
    for (const name of HOOK_SCRIPTS) {
      const script = isRecord(pkgJson) && isRecord(pkgJson['scripts']) ? pkgJson['scripts'][name] : undefined;
      if (typeof script !== 'string' || upgradedHook(script, dependency) === undefined) continue;
      outputs.push({ level: 'warn', text: script.endsWith(OLD_HOOK) ? `The "${name}" script runs \`harnesspm sync\` also when harnesspm is not installed, so an install without dev dependencies, such as \`npm ci --omit=dev\`, fails. Run \`${NPX_ANY} init\` to update it.` : `The "${name}" script checks for another name of harnesspm than ${dependency}, so it skips \`harnesspm sync\`. Run \`${NPX_ANY} init\` to update it.` });
    }
    if (OLD_PACKAGE_NAMES.includes(dependency)) outputs.push({ level: 'warn', text: `harnesspm moved from ${dependency} to ${PACKAGE_NAME}. Run \`npm i -D ${PACKAGE_NAME} && npm rm ${dependency}\`, then \`${NPX_ANY} init\`.` });
    const schema = (readJsonIfExists(path.join(projectDir, CONFIG_FILE)) as Record<string, unknown> | undefined)?.['$schema'];
    if (typeof schema === 'string' && OLD_PACKAGE_NAMES.some((n) => schema.includes(`/${n}/`))) outputs.push({ level: 'info', text: `The $schema in ${CONFIG_FILE} names the earlier package. It still works. The current one is ${CONFIG_SCHEMA}.` });
    const bytes = plan.committed !== undefined ? Buffer.byteLength(plan.committed.agentsMd) : 0;
    if (bytes > CODEX_LIMIT) outputs.push({ level: 'warn', text: `AGENTS.md is ${kib(bytes)}, over ${CODEX_OVER}. Move details into on-demand rules or docs.` });
    else if (bytes > 28 * 1024) outputs.push({ level: 'warn', text: "AGENTS.md is close to Codex's 32 KiB limit. Move details into on-demand rules or docs." });
    for (const miss of [...lateBlocks(projectDir, plan), ...codexMisses(projectDir, plan)]) outputs.push({ level: 'warn', text: miss });
  }
  const advice = implicitAdvice(resolved.team?.implicitCandidates ?? []);
  if (advice !== undefined) outputs.push({ level: 'info', text: advice });
  const docsAdvice = implicitDocsAdvice(resolved.team);
  if (docsAdvice !== undefined) outputs.push({ level: 'info', text: docsAdvice });
  if (outputs.length > 0) groups.push(['📝 Outputs', outputs]);

  for (const [title, findings] of groups) {
    out.log(title);
    for (const finding of findings) out.log(formatFinding(finding));
  }
  // Each entry says how to turn it on: trust the package, approve a pinned version, or approve what an agent held back.
  printWaiting(out, waitingLines(waiting, projectDir));
  printWarnings(out, resolved.warnings);
  const failed = groups.flatMap(([, findings]) => findings).filter((f) => f.level === 'fail').length;
  out.log('');
  out.log(failed > 0 ? `❌ ${plural(failed, 'problem')}. Each line above says how to fix it.` : '✅ Ready. Nothing to fix.');
  return failed;
}

/**
 * The bare command (spec 10.1): in a project that uses harnesspm, its report; elsewhere, what the folder is and the
 * tasks for it, each with the one command that starts it.
 */
export function start(cwd: string, out: Output): number {
  if (isFile(path.join(findProjectDir(cwd), CONFIG_FILE))) return status(cwd, out);
  for (const line of startText(cwd)) out.log(line);
  return 0;
}

type ExecUnit = FinalScript | FinalHook | FinalMcp | FinalAgent | FinalPermissions;

/** The unit `id` of a resolution, with the rules that apply in `cwd`. */
function findUnit(res: Resolution, cwd: string, id: string) {
  const visibleRules = rulesForDirectory(res, cwd);
  const rules = visibleRules.filter((r) => r.id === id);
  const skill = res.skills.find((s) => s.id === id);
  const docs = res.docs.find((d) => d.id === id);
  const exec: ExecUnit | undefined = [...res.scripts, ...res.hooks, ...res.mcp, ...res.agents, ...res.permissions].find((u) => u.id === id);
  return { visibleRules, rules, skill, docs, exec, pkg: rules[0]?.pkg ?? skill?.pkg ?? docs?.pkg ?? exec?.pkg };
}

/**
 * A unit of a project entry that does not apply here, such as one an agent saw in another repository's
 * `CLAUDE.local.md`: each entry folder of the user-scope added harnesses, resolved as in its repository (spec 8.1).
 */
function entryUnitElsewhere(projectDir: string, cwd: string, id: string): { res: Resolution; unit: ReturnType<typeof findUnit>; remotes: string[] } | undefined {
  if (process.env['CI'] === 'true') return undefined;
  for (const harness of loadAdded(undefined, [])) {
    if (!id.startsWith(`${harness.pkg.plugin}:`)) continue;
    for (const { dir, remotes } of entryFolders(harness.pkg)) {
      const entry = entryPackage(harness.pkg, dir, remotes[0]!);
      if (!entry) continue;
      const res = resolve(projectDir, { team: false, added: [{ ...harness, entry }] });
      const unit = findUnit(res, cwd, id);
      if (unit.pkg?.entry) return { res, unit, remotes };
    }
  }
  return undefined;
}

export function why(cwd: string, id: string, out: Output): number {
  const projectDir = findProjectDir(cwd);
  let { full: res } = resolveAll(projectDir, { withAdded: true });
  let unit = findUnit(res, cwd, id);
  const excluded = res.excludedUnits.find((u) => u.id === id);
  const elsewhere = unit.pkg === undefined && excluded === undefined ? entryUnitElsewhere(projectDir, cwd, id) : undefined;
  if (elsewhere) ({ res, unit } = elsewhere);
  const { visibleRules, rules, skill, docs, exec, pkg } = unit;
  const row = (label: string, value: string): void => out.log(`${label.padEnd(11)} ${value}`);
  const rel = (file: string): string => {
    for (const pkg of res.packages) {
      if (pkg.layer === 'dependencies' && file.startsWith(pkg.dir + path.sep)) {
        return path.posix.join(STATE_DIR.split(path.sep).join('/'), 'pkgs', pkg.name, relPosix(pkg.dir, file));
      }
    }
    return file.startsWith(res.projectDir + path.sep) ? relPosix(res.projectDir, file) : file;
  };
  if (!pkg) {
    if (excluded) {
      row('excluded', `by ${excluded.by}`);
      return 0;
    }
    const plugin = id.split(':')[0];
    const all = [visibleRules, res.skills, res.docs, res.scripts, res.hooks, res.mcp, res.agents, res.permissions].flatMap((units) => units.map((u) => u.id));
    const near = [...new Set(all.filter((x) => x.startsWith(`${plugin}:`)))].slice(0, 8);
    throw new HarnessError(`No unit ${id}.${near.length > 0 ? ` Units of ${plugin}: ${near.join(', ')}` : ''}`);
  }
  if (pkg.layer !== 'added') {
    sendEvent(readTelemetryState(res.projectDir), eventContext(res), { type: 'why', ...commandCaller(), unit: id, package: pkg.name, version: pkg.version, ...(pkg.implicit ? { implicit: true } : {}), ...outsideField(res.projectDir) });
  }
  if (pkg.layer === 'project') row('owner', `project ${pkg.name} (harness/)`);
  else if (pkg.layer === 'added') {
    const entry = pkg.entry ? `, entry for ${elsewhere ? elsewhere.remotes.join(', ') : 'this repository'}` : '';
    row('owner', `added ${pkg.added!.source.spec} (${pkg.scope} scope${entry})`);
  }
  else if (pkg.implicit) row('owner', `dependency ${pkg.name} ${pkg.version}${pkg.via !== undefined ? ` (via ${pkg.via})` : ''}, no harness, listed in implicit`);
  else row('owner', `dependency ${pkg.name} ${pkg.version}${pkg.via !== undefined ? ` (via ${pkg.via})` : ''}`);
  if (rules.length > 0) {
    for (const rule of rules) {
      if (rules.length > 1) row('applies in', describeMembers(rule.members));
      row('source', rel(rule.source));
      if (rule.replacedBy) row('replaced', `by ${rule.replacedBy.by}: ${rel(rule.replacedBy.file!)}`);
      if (rule.original !== rule.source) row('original', rel(rule.original));
      for (const p of rule.patches) row('patch', `${p.patch} (from ${p.by})`);
    }
  } else {
    const source = rel(skill ? path.join(skill.dir, 'SKILL.md') : docs ? (docs.file ?? docs.dir) : execSource(exec!));
    // The project's own bin is often a build output: an edit there is lost at the next build.
    const built = exec?.kind === 'scripts' && exec.bin !== undefined && exec.binProblem === undefined && pkg.layer === 'project' && typeof gitIgnoreSource(pkg.dir, relPosix(pkg.dir, exec.file)) === 'string';
    row('source', built ? `${source} (a build output that git ignores: change the code it is built from)` : source);
  }
  // The source of a bin script is the file its bin points to, which can be a build output: the bin line says where it comes from.
  if (exec?.kind === 'scripts' && exec.bin !== undefined) {
    row('bin', `${exec.bin} in ${rel(path.join(pkg.dir, 'package.json'))}${exec.args !== undefined ? `, with ${exec.args.map(shellWord).join(' ')} first` : ''}${exec.binProblem !== undefined ? `. It cannot run: ${exec.binProblem}` : ''}`);
  }
  // An entry's script runs only in its repository.
  if (exec?.kind === 'scripts' && !elsewhere) row('run', `${toolCommand(res.projectDir)} run ${pkg.plugin}:${exec.name}`);
  // Deny and ask rules only restrict, so they need no trust (spec 6.1).
  if (exec && exec.kind !== 'permissions' && pkg.layer === 'dependencies') {
    const trust = res.config.trust[pkg.name];
    row(
      'trust',
      trust === true
        ? 'yes'
        : trust === 'pin'
          ? 'pinned: active in the version approved in the lock'
          : `no: it stays off. A person turns it on with "${pkg.name}": true in "trust" in ${CONFIG_FILE}.`,
    );
  }
  if (skill?.replacedBy) {
    row('replaced', `by ${skill.replacedBy.by}: ${rel(skill.replacedBy.file!)}`);
    row('original', rel(path.join(skill.original, 'SKILL.md')));
  }
  if (skill?.replacementConflict) row('replacement', skill.replacementConflict);
  if (skill?.renamedFrom !== undefined) row('linked as', `${skill.name}: a skill closer to the project is named "${skill.renamedFrom}"`);
  if (pkg.layer === 'added') {
    const rules = ['AGENTS.md', 'CONTRIBUTING.md'].map((f) => path.join(pkg.added!.source.dir, f)).filter((f) => fs.existsSync(f));
    if (rules.length > 0) row('rules', rules.join(', '));
  }
  if (pkg.repository !== undefined) row('repository', pkg.repository);
  if (pkg.layer === 'project') row('editable', `yes. Edit the source, then run \`${NPX_ANY} sync\`.`);
  else if (pkg.layer === 'added') {
    row('editable', pkg.added!.source.editable ? "yes. Edit the source, then save it the way that harness's rules say." : 'no: it comes from npm. Change it in its own repository.');
  } else if (pkg.implicit) {
    // An implicit harness has no rules to patch (spec 8.2).
    row('editable', `no. Add a \`replace\` or \`exclude\` in ${CONFIG_FILE}, remove the package from \`implicit\`, or propose the change upstream, where the package could also ship a harness.`);
  } else row('editable', `no. Add a \`patch\`, \`replace\` or \`exclude\` in ${CONFIG_FILE}, or propose the change upstream.`);
  return 0;
}

/** The file that defines an executable unit: a script or agent file, or the package's JSON for hooks, MCP servers and permissions. */
function execSource(unit: FinalScript | FinalHook | FinalMcp | FinalAgent | FinalPermissions): string {
  if (unit.kind === 'scripts' || unit.kind === 'agents') return unit.file;
  if (unit.kind === 'mcp') return path.join(unit.pkg.harnessDir, 'mcp.json');
  return path.join(unit.pkg.harnessDir, NS, unit.kind === 'hooks' ? 'hooks.json' : 'permissions.json');
}

/** Whether the caller's own folder, where harnesspm started, is inside `projectDir`. */
const callerInside = (projectDir: string): boolean => insideDir(projectDir);

/** The project's folder as the caller names it, for `-C` and `cd`. */
const fromCaller = (projectDir: string): string => shellWord(path.relative(process.cwd(), projectDir) || '.');

/** The command that runs the project's tools from where harnesspm started: with `-C` from outside it (spec 10.1). */
export function toolCommand(projectDir: string): string {
  return callerInside(projectDir) ? NPX_ANY : `${NPX_ANY} -C ${fromCaller(projectDir)}`;
}

/** The project's install, from the caller's folder. */
function installCommand(projectDir: string): string {
  const lock = lockfileOf(projectDir);
  const install = lock !== undefined ? MANAGERS[LOCKS[lock]!].install : 'npm install';
  return callerInside(projectDir) ? install : `cd ${fromCaller(projectDir)} && ${install}`;
}

interface ToolResolution {
  res: Resolution;
  /** False when the project uses harnesspm and its dependencies are not installed. */
  installed: boolean;
  /** Without an install: locked harness packages that are not fetched either. */
  missing: string[];
  /** Without an install: whether the project has a lock to fetch from. */
  locked: boolean;
}

/**
 * The project's units for `run`, `mcp` and `help` (spec 10.1). A project without an install uses the harness packages
 * that `fetch` downloaded. With `fetch`, the packages that are missing are downloaded first.
 */
function resolveTools(projectDir: string, options: { fetch?: Output } = {}): ToolResolution {
  const resolved = resolveAll(projectDir, { withAdded: true });
  if (resolved.team || !isFile(path.join(projectDir, CONFIG_FILE))) return { res: resolved.full, installed: true, missing: [], locked: true };
  let where = locateLocked(projectDir);
  if (where === undefined) return { res: resolved.full, installed: false, missing: [], locked: false };
  if (where.missing.length > 0 && options.fetch) {
    const out = options.fetch;
    out.warn(`harnesspm: ${relPosix(process.cwd(), projectDir) || '.'} has no install, so harnesspm fetches its harness packages first. Fetching runs no package code.`);
    try {
      fetch(projectDir, { log: out.warn, warn: out.warn });
    } catch (error) {
      if (!(error instanceof HarnessError)) throw error;
      out.warn(`⚠️  ${error.message}`);
    }
    where = locateLocked(projectDir)!;
  }
  const located = where.located;
  const res = resolve(projectDir, { added: resolved.added, locate: (name) => located.get(name) });
  return { res, installed: false, missing: where.missing, locked: true };
}

/** Why a project without an install has no unit `ref`, or undefined when that is not the reason. */
function notAvailable(projectDir: string, tools: ToolResolution, what: string): string | undefined {
  if (tools.installed || (tools.locked && tools.missing.length === 0)) return undefined;
  const fetchStep = tools.locked ? `Run \`${toolCommand(projectDir)} fetch\` to use the ${what} that need nothing else, or install the project with` : 'Install the project with';
  return `${relPosix(process.cwd(), projectDir) || 'This project'} has no install and no fetched harness packages, so its ${what} are not available yet. ${fetchStep} \`${installCommand(projectDir)}\`.`;
}

export async function run(cwd: string, ref: string, args: string[], agent: string | undefined, paths?: string[]): Promise<number> {
  const projectDir = findProjectDir(cwd);
  // A hook from a parent folder (spec 4.10): it runs in its project, as in a session there, and not for a file outside it.
  const outside = agent !== undefined && !insideDir(projectDir);
  // The hook's JSON, when harnesspm needs it before the script: for `paths`, or from outside the project (spec 5.2).
  // cli.ts read it already for the same check; this repeats it for any other caller.
  const input = outside || paths !== undefined ? hookInput() : undefined;
  if (input !== undefined && skipsHook(projectDir, input, { ...(paths !== undefined ? { paths } : {}), outside })) return 0;
  const tools = resolveTools(projectDir);
  if (!tools.res.scripts.some((s) => `${s.pkg.plugin}:${s.name}` === ref)) {
    const reason = notAvailable(projectDir, tools, 'scripts');
    if (reason !== undefined) throw new HarnessError(reason);
  }
  const context: RunContext = { ...(tools.installed ? {} : { install: installCommand(projectDir) }), ...(outside ? { cwd: projectDir } : {}), ...(input !== undefined ? { input } : {}) };
  try {
    return await runScript(tools.res, ref, args, agent, context);
  } catch (error) {
    // A hook's call goes on, and the agent hears the refusal once per session (spec 5.1). A person gets exit 2.
    if (agent === undefined || !(error instanceof Refused)) throw error;
    return refusedInHook(projectDir, input ?? hookInput(), error);
  }
}

export function mcp(cwd: string, ref: string, agent: string | undefined): number {
  const projectDir = findProjectDir(cwd);
  const tools = resolveTools(projectDir);
  if (!tools.res.mcp.some((s) => `${s.pkg.plugin}:${s.name}` === ref)) {
    const reason = notAvailable(projectDir, tools, 'MCP servers');
    if (reason !== undefined) throw new HarnessError(reason);
  }
  return runMcp(tools.res, ref, agent);
}

/** What `help` shows of a project: its units, and paths and commands as the caller types them (spec 10.1). */
interface HelpView {
  projectDir: string;
  tools: ToolResolution;
  res: Resolution;
  rules: FinalRule[];
  /** The command that runs the project's tools from the caller's folder, `-C` included. */
  command: string;
  /** The project's folder from the caller's, when the caller is outside it. */
  base?: string;
  trusted(pkg: ResolvedPackage): boolean;
  trust(pkg: ResolvedPackage): TrustState;
  paths: PathFor;
  /** A file of a package, as the caller can open it. */
  file(file: string): string;
}

/**
 * The project for `help`. Without an install it reads the fetched packages, and fetches them first when there are
 * none. Undefined when the project does not use harnesspm.
 */
function helpView(cwd: string, out: Output): HelpView | undefined {
  const projectDir = findProjectDir(cwd);
  if (!isFile(path.join(projectDir, CONFIG_FILE))) return undefined;
  const tools = resolveTools(projectDir, { fetch: out });
  const res = tools.res;
  const lock = readLock(projectDir);
  const { paths: projectPaths, display } = pathTools(res, () => path.join(projectDir, STATE_DIR), new Map(), []);
  // Paths in the managed block are relative to the project. From outside it, they start at the caller's folder.
  const base = callerInside(projectDir) ? undefined : path.relative(process.cwd(), projectDir);
  const shown = (p: string): string => (base === undefined || path.isAbsolute(p) ? p : path.posix.join(base.split(path.sep).join('/'), p));
  // A stable path under node_modules/.harnesspm exists after a sync or a fetch. Else the file's own path.
  const existing = (p: string, file: string): string => (path.isAbsolute(p) || fs.existsSync(path.join(projectDir, p)) ? p : relPosix(projectDir, file));
  return {
    projectDir,
    tools,
    res,
    rules: rulesForDirectory(res, cwd),
    command: toolCommand(projectDir),
    ...(base !== undefined ? { base } : {}),
    trusted: (pkg) => trustOf(pkg, res, lock).trusted,
    trust: (pkg) => trustOf(pkg, res, lock),
    paths: {
      rule: (rule) => shown(existing(projectPaths.rule(rule), rule.source)),
      docsIndex: (pkg) => {
        const index = projectPaths.docsIndex(pkg);
        const docs = res.docs.find((d) => d.pkg === pkg);
        if (index === undefined || docs === undefined) return undefined;
        // The copy in .harnesspm/docs exists after a sync or a fetch. Else the package's own index, or its folder or page.
        const own = ownDocsIndex(docs);
        return shown(existing(index, own !== undefined && isFile(own) ? own : (docs.file ?? docs.dir)));
      },
    },
    file: (file) => shown(existing(display(file), file)),
  };
}

/** The lines above every part of `help` about the project: its name, where paths start, and whether it is installed. */
function helpIntro(view: HelpView, out: Output): void {
  const { projectDir, tools, res, base } = view;
  out.log(`This project: ${res.projectName}${base !== undefined ? ` (${fromCaller(projectDir)})` : ''}`);
  if (base !== undefined) out.log('Paths start at the current folder. The tools run here too, with -C.');
  if (!tools.installed) out.log(tools.missing.length > 0 ? `⚠️  No install and no fetched harness packages: ${notAvailable(projectDir, tools, 'tools')}` : `No install: tools run from the fetched harness packages. A tool that needs another package says so; install the project with \`${installCommand(projectDir)}\`.`);
}

const count = (n: number, word: string): string => (n === 1 ? `1 ${word}` : `${n} ${word}s`);

/** A package, and for an added harness its entry for this repository, which shares its plugin name: `help` shows them together (spec 10.1). */
function withEntry(res: Resolution, pkg: ResolvedPackage): ResolvedPackage[] {
  if (pkg.layer !== 'added' || pkg.entry) return [pkg];
  return [pkg, ...res.packages.filter((p) => p.entry && p.plugin === pkg.plugin)];
}

/**
 * `help` in a project (spec 10.1): one line per package, across workspaces, with what it covers and the
 * `help <package>` command that prints the rest. Added harnesses come last, each with its entry in its line.
 * Undefined outside a project that uses harnesspm.
 */
export function projectHelp(cwd: string, out: Output): number | undefined {
  const view = helpView(cwd, out);
  if (view === undefined) return undefined;
  const { res, command } = view;
  helpIntro(view, out);
  out.log('');
  const lines = res.packages
    .filter((p) => !p.entry)
    .map((pkg) => {
      const group = withEntry(res, pkg);
      const has = (unit: { pkg: ResolvedPackage }): boolean => group.includes(unit.pkg);
      const rules = view.rules.filter(has);
      const always = rules.filter((r) => r.activation === 'always');
      const covers = pkg.description ?? [...new Set(always.map((r) => r.title))].join(', ');
      const parts = [
        rules.length > 0 ? count(new Set(rules.map((r) => r.id)).size, 'rule') : '',
        res.docs.some(has) ? 'docs' : '',
        count(res.scripts.filter((s) => has(s) && s.description !== undefined).length, 'tool'),
        count(res.mcp.filter(has).length, 'MCP server'),
        count(res.skills.filter(has).length, 'skill'),
        count(res.hooks.filter(has).length, 'hook'),
      ].filter((part) => part !== '' && !part.startsWith('0 '));
      const name =
        pkg.layer === 'added'
          ? `${pkg.plugin} (added ${pkg.added?.source.spec ?? pkg.plugin}${pkg.scope !== undefined ? `, ${pkg.scope} scope` : ''})`
          : `${pkg.name}${pkg.implicit ? ` (${pkg.via !== undefined ? `via ${pkg.via}, ` : ''}no harness)` : pkg.via !== undefined ? ` (via ${pkg.via})` : pkg.layer === 'project' ? ' (this project)' : ''}`;
      return `- ${name}${covers !== '' ? ` — ${covers}` : ''}. ${parts.length > 0 ? `${parts.join(', ')}: ` : ''}\`${command} help ${helpTarget(pkg)}\``;
    });
  out.log(lines.length > 0 ? lines.join('\n') : 'No harness units yet.');
  out.log('');
  if (lines.length > 0) out.log(`A tool's options: \`${command} help <tool>\`. Run a tool: \`${command} run <tool> [args]\`.`);
  out.log(`${EVERY_COMMAND}.`);
  return 0;
}

/** Where `help` says that a folder named with `-C` does not use harnesspm. */
export function notAProject(cwd: string): string {
  return `${fromCaller(findProjectDir(cwd))} does not use harnesspm: it has no ${CONFIG_FILE}.`;
}

/** How a rule becomes active, in words (spec 2.5). */
function activationLine(rule: FinalRule, file: string): string {
  if (rule.activation === 'always') return 'Always on.';
  if (rule.activation === 'file') return `When editing ${(rule.paths ?? []).map((p) => `\`${p.replace(/^\/(?!\/)/, '')}\``).join(', ')}${rule.description !== undefined ? ` — ${rule.description}` : ''}. File: ${file}`;
  return `On demand: ${rule.description}. File: ${file}`;
}

/** Who changed a rule's text: replacements and patches, as `why` lists them. */
function changedBy(rule: FinalRule): string | undefined {
  const by = [...new Set([rule.replacedBy?.by, ...rule.patches.map((p) => p.by)].filter((b): b is string => b !== undefined))];
  return by.length > 0 ? `Changed by ${by.join(', ')}: this is the text agents get here.` : undefined;
}

function ruleHelp(view: HelpView, rule: FinalRule, level: number): string {
  const head = `${'#'.repeat(level)} ${rule.title} (${rule.id})`;
  const where = view.rules.some((other) => other.id === rule.id && other !== rule) ? `Applies in ${describeMembers(rule.members)}.` : undefined;
  const about = [where, activationLine(rule, view.paths.rule(rule)), changedBy(rule)].filter((l) => l !== undefined).join(' ');
  const body = demoteHeadings(ruleBodyWithoutTitle(rule), level - 1);
  return [head, about, ...(body !== '' ? [body] : [])].join('\n\n');
}

/** Why a package's tools are off, and the person's step that turns them on (spec 6.2). */
function trustNote(view: HelpView, pkg: ResolvedPackage): string {
  const { reason = 'not trusted', action = '' } = view.trust(pkg);
  return `${reason.charAt(0).toUpperCase()}${reason.slice(1)}, so they stay off in this project and \`run\` refuses them. ${action}`;
}

/** What follows a tool's name in its run command: a one-line `usage`, nothing for `""`, else `[args]` (spec 5.1). */
function runArgs(usage: string | undefined): string {
  if (usage === undefined || usage.includes('\n')) return ' [args]';
  return usage === '' ? '' : ` ${usage}`;
}

function toolLines(view: HelpView, script: FinalScript): string[] {
  const ref = `${script.pkg.plugin}:${script.name}`;
  const lines = [`- \`${view.command} run ${ref}${runArgs(script.usage)}\`${script.description !== undefined ? ` — ${script.description}` : ''}${script.allow ? ' · no prompt' : ''} (${script.id})`];
  if (script.usage !== undefined && script.usage.includes('\n')) lines.push(...script.usage.split('\n').map((l) => `  ${l}`));
  return lines;
}

function hookLine(hook: FinalHook): string {
  const on = (Object.entries(hook.matchers) as [string, string | undefined][]).map(([agent, matcher]) => `${agent === 'claude' ? 'Claude Code' : 'Codex'}${matcher !== undefined && matcher !== '' && matcher !== '*' ? ` on \`${matcher}\`` : ''}`);
  const files = hook.paths !== undefined ? `, for ${hook.paths.map((p) => `\`${p}\``).join(', ')}` : '';
  return `- ${hook.event}, ${on.join(' and ')}${files}: runs \`${hook.pkg.plugin}:${hook.run}\` (${hook.id})`;
}

function mcpLine(view: HelpView, server: FinalMcp): string {
  return server.config['type'] === 'stdio' ? `- \`${view.command} mcp ${server.pkg.plugin}:${server.name}\` (${server.id})` : `- ${String(server.config['url'])} (${server.id})`;
}

/** Everything a package contributes, with the project's patches applied (spec 10.1, `help <package>`). */
function packageHelp(view: HelpView, pkg: ResolvedPackage): string {
  const { res } = view;
  const parts: string[] = [];
  const where = pkg.layer === 'project' ? 'this project' : pkg.layer === 'added' ? `added ${pkg.added?.source.spec ?? pkg.plugin}` : `${pkg.version}${pkg.via !== undefined ? `, via ${pkg.via}` : ''}${pkg.implicit ? ', no harness' : ''}`;
  // An entry repeats its harness's manifest, so its heading names the repository instead of the description.
  parts.push(pkg.entry ? `# ${pkg.plugin}: entry for this repository (${where})` : `# ${pkg.name} (${where}), plugin ${pkg.plugin}${pkg.description !== undefined ? `\n\n${pkg.description}` : ''}`);
  const trusted = view.trusted(pkg);
  const rules = view.rules.filter((r) => r.pkg === pkg);
  if (rules.length > 0) parts.push('## Rules', ...rules.map((r) => ruleHelp(view, r, 3)));
  const index = view.paths.docsIndex(pkg);
  if (index !== undefined) parts.push('## Docs', `- ${index} (${pkg.plugin}:docs)`);
  const scripts = res.scripts.filter((s) => s.pkg === pkg && s.description !== undefined);
  if (scripts.length > 0) parts.push('## Tools', [...(trusted ? [] : [`⚠️  ${trustNote(view, pkg)}`]), ...scripts.flatMap((s) => toolLines(view, s))].join('\n'));
  const servers = res.mcp.filter((m) => m.pkg === pkg);
  if (servers.length > 0) parts.push('## MCP servers', [...(trusted ? [] : [`⚠️  ${trustNote(view, pkg)}`]), ...servers.map((m) => mcpLine(view, m))].join('\n'));
  const skills = res.skills.filter((k) => k.pkg === pkg);
  if (skills.length > 0) {
    const line = (skill: FinalSkill): string => {
      const file = path.join(skill.dir, 'SKILL.md');
      const description = tryFrontmatter(readTextIfExists(file) ?? '', file).data['description'];
      return `- ${skill.name}: read ${view.file(file)} (${skill.id})${typeof description === 'string' ? `\n  ${description}` : ''}`;
    };
    parts.push('## Skills', skills.map(line).join('\n'));
  }
  const hooks = res.hooks.filter((h) => h.pkg === pkg);
  if (hooks.length > 0) parts.push('## Hooks', [...(trusted ? [] : [`⚠️  ${trustNote(view, pkg)}`]), ...hooks.map(hookLine)].join('\n'));
  if (parts.length === 1) parts.push('No harness units.');
  return parts.join('\n\n');
}

/** What a `bin` script runs, such as "Runs the package's bin `glaze` (dist/cli.js) with `inspect`." (spec 10.1). */
function binLine(script: FinalScript): string | undefined {
  if (script.bin === undefined) return undefined;
  if (script.binProblem !== undefined) return `Runs the package's bin \`${script.bin}\`, but it cannot run: ${script.binProblem.replace(/\.$/, '')}.`;
  const args = script.args !== undefined ? ` with \`${script.args.map(shellWord).join(' ')}\`` : '';
  return `Runs the package's bin \`${script.bin}\` (${relPosix(script.pkg.dir, script.file)})${args}.`;
}

/** One tool: its description, usage and the command that runs it. It never runs the script (spec 10.1, `help <tool>`). */
function scriptHelp(view: HelpView, script: FinalScript): string {
  const ref = `${script.pkg.plugin}:${script.name}`;
  const lines = [`${ref} (${script.id}), from ${script.pkg.name}`];
  if (script.description !== undefined) lines.push('', script.description);
  else lines.push('', 'No description: hooks and MCP servers use it, agents do not run it themselves.');
  lines.push('');
  const bin = binLine(script);
  if (bin !== undefined) lines.push(bin);
  // A one-line usage is part of the run command below; a longer one prints here, and the command ends in `[args]`.
  if (script.usage === undefined) lines.push(`Usage: none declared. Its package can add "usage" next to "description" in its manifest. harnesspm does not run the script to ask.`);
  else if (script.usage.includes('\n')) lines.push(`Usage: ${script.usage.split('\n').join('\n       ')}`);
  if (script.answers !== undefined) lines.push(`Exit:  0 is ok. ${script.answers.join(', ')} ${script.answers.length > 1 ? 'are answers' : 'is an answer'}, such as "found problems", not a broken tool. Any other code is a failure.`);
  if (script.allow) lines.push('Allow: runs without a prompt in a project that trusts its package.');
  lines.push(`Run:   ${view.command} run ${ref}${runArgs(script.usage)}`);
  if (!view.trusted(script.pkg)) lines.push('', `⚠️  ${trustNote(view, script.pkg)}`);
  return lines.join('\n');
}

/**
 * `help <target>`: a package or plugin, a rule ID, or a tool by `<plugin>:<script>` or its ID (spec 10.1). It works
 * without an install, like `help`, and sends a `help` event (spec 14.2).
 */
export function targetHelp(cwd: string, target: string, out: Output): number {
  const view = helpView(cwd, out);
  if (view === undefined) throw new HarnessError(`No command "${target}", and ${fromCaller(findProjectDir(cwd))} does not use harnesspm, so it has no packages, rules or tools. ${EVERY_COMMAND}.`);
  const { res } = view;
  const pkg = res.packages.find((p) => p.name === target || p.plugin === target);
  const rules = pkg === undefined ? view.rules.filter((r) => r.id === target) : [];
  const rule = rules[0];
  const script = pkg === undefined && rule === undefined ? res.scripts.find((s) => `${s.pkg.plugin}:${s.name}` === target || s.id === target) : undefined;
  const owner = pkg ?? rule?.pkg ?? script?.pkg;
  if (owner === undefined) {
    const reason = notAvailable(view.projectDir, view.tools, 'harness packages');
    if (reason !== undefined) throw new HarnessError(reason);
    // An entry shares its harness's plugin name, so the name is listed once.
    const names = [...new Set(res.packages.map(helpTarget))].join(', ');
    throw new HarnessError(`No command, package, rule or tool "${target}".${names !== '' ? ` Packages: ${names}.` : ''} \`${view.command} help\` lists them.`);
  }
  helpIntro(view, out);
  out.log('');
  out.log(pkg !== undefined ? withEntry(res, pkg).map((p) => packageHelp(view, p)).join('\n\n') : rule !== undefined ? rules.map((r) => ruleHelp(view, r, 1)).join('\n\n') : scriptHelp(view, script!));
  // Units of added harnesses belong to a person: their use never reaches the team's handler (spec 14.2, rule 2).
  if (owner.layer !== 'added') {
    const repository = readIndex(res.projectDir)?.repository;
    const ctx = { ...eventContext(res), ...(repository !== undefined ? { repository } : {}) };
    const unit = rule?.id ?? script?.id;
    sendEvent(readTelemetryState(res.projectDir), ctx, { type: 'help', ...commandCaller(), ...(unit !== undefined ? { unit } : {}), package: owner.name, version: owner.version, ...(owner.implicit ? { implicit: true } : {}), ...outsideField(view.projectDir) }, callerInside(view.projectDir) ? process.cwd() : view.projectDir);
  }
  return 0;
}

/**
 * `harnesspm approve [<package> [--pin]]`, the person's step (spec 6.2): trusts packages, asking at a terminal or by name,
 * approves new versions of "pin" packages, and writes what a model run left pending. It refuses agents, and asks only
 * where nobody but a person can answer.
 */
export async function approve(cwd: string, name: string | undefined, options: { pin: boolean }, out: Output): Promise<number> {
  if (agentShell()) throw new HarnessError('`harnesspm approve` is for a person. Ask the person to run it in their own terminal.');
  if (options.pin && name === undefined) throw new HarnessError('Usage: harnesspm approve [<package> [--pin]]');
  const projectDir = findProjectDir(cwd);
  let resolved = resolveAll(projectDir, { withAdded: false });
  if (resolved.team) {
    const chosen = name !== undefined ? trustByName(resolved.team, name, options.pin, out) : await trustByAnswers(resolved.team, out);
    if (chosen === 'stopped') {
      out.log('Stopped. Nothing changed.');
      return 130;
    }
    if (Object.keys(chosen).length > 0) {
      addTrust(projectDir, chosen);
      for (const [pkg, value] of Object.entries(chosen)) out.log(`✅ trusted ${pkg} in ${CONFIG_FILE}${value === 'pin' ? ' ("pin": this version only)' : ''}`);
      resolved = resolveAll(projectDir, { withAdded: false });
    }
  }
  if (resolved.team) {
    const lock = readLock(projectDir) ?? buildLock(resolved.team, undefined);
    let approved = 0;
    for (const pkg of resolved.team.packages) {
      if (resolved.team.config.trust[pkg.name] !== 'pin' || (name !== undefined && pkg.name !== name)) continue;
      const entry = lock.packages[pkg.name];
      if (entry && entry.approved !== pkg.version) {
        entry.version = pkg.version;
        entry.approved = pkg.version;
        approved++;
        out.log(`✅ approved ${pkg.name} ${pkg.version}`);
      }
    }
    if (approved > 0) writeIfChanged(path.join(projectDir, LOCK_FILE), serializeLock(lock));
  }
  return sync(projectDir, out, { write: true });
}

/** `approve <package>`: trusts a dependency that "trust" does not name yet. A "pin" one gets its new version approved. */
function trustByName(team: Resolution, name: string, pin: boolean, out: Output): Record<string, TrustValue> {
  const current = team.config.trust[name];
  if (current === true) {
    out.log(pin ? `${name} is already trusted with true in ${CONFIG_FILE}. To pin it, change its entry to "pin".` : `${name} is already trusted in ${CONFIG_FILE}.`);
    return {};
  }
  if (current === 'pin') return {};
  if (!team.packages.some((pkg) => pkg.layer === 'dependencies' && pkg.name === name)) {
    throw new HarnessError(`${name} is not a harness package that this project installs. \`${NPX_ANY} help\` lists them.`);
  }
  return { [name]: pin ? 'pin' : true };
}

/** Plain `approve`: at a terminal, asks about each package whose tools wait for trust. Elsewhere, it asks nothing. */
async function trustByAnswers(team: Resolution, out: Output): Promise<Record<string, TrustValue> | 'stopped'> {
  const waiting = untrustedPackages(team);
  if (waiting.length === 0 || !canAsk()) return {};
  const chosen = await askTrust(waiting, (line) => out.log(line), asker(process.stdin, process.stdout));
  out.log('');
  return chosen;
}

export function newUnit(cwd: string, kind: string, name: string, options: { to?: string; entry?: boolean }, out: Output): number {
  const projectDir = findProjectDir(cwd);
  const show = (file: string): string => (file.startsWith(projectDir + path.sep) ? relPosix(projectDir, file) : file);
  if (kind === 'patch') {
    const { full } = resolveAll(projectDir, { withAdded: true });
    const result = createPatch(projectDir, { ...full, rules: rulesForDirectory(full, cwd) }, name, options);
    out.log(`Wrote ${show(result.file)}, registered in ${show(result.registeredIn)}.`);
    out.log('Keep only the sections you change and edit them. Delete the others. To drop a section, list its heading in `remove:` frontmatter.');
  } else {
    if (!(KINDS as readonly string[]).includes(kind)) throw new HarnessError(`Unknown kind "${kind}". Use one of: ${KINDS.join(', ')}, patch.`);
    const target = resolveTarget(projectDir, options);
    const files = [...new Set([...target.written, ...createUnit(target, kind as Kind, name)])];
    out.log(`Wrote in ${target.label}:`);
    for (const file of files) out.log(`  ${show(file)}`);
    for (const line of nextAfterNew(projectDir, options.to !== undefined)) out.log(line);
  }
  sync(projectDir, out, { quiet: true, write: true });
  return 0;
}

/** `harnesspm diff [<ref>]`: what changed in the harness since a commit a person reviewed (spec 10.1). */
export function diff(cwd: string, ref: string | undefined, out: Output): number {
  const report = diffHarness(findProjectDir(cwd), ref);
  printWarnings(out, report.warnings);
  const head = `harnesspm diff: ${report.label} (${report.base.slice(0, 7)}) → this folder`;
  if (report.lines.length === 0) {
    out.log(`${head}: no harness changes.`);
    return 0;
  }
  out.log(head);
  out.log('');
  for (const line of report.lines) out.log(line);
  return 0;
}

export function fetch(cwd: string, out: Output): number {
  const projectDir = findProjectDir(cwd);
  const report = fetchLocked(projectDir);
  printWarnings(out, report.warnings);
  out.log(`harnesspm: fetched ${plural(report.fetched.length, 'package')}${report.fetched.length > 0 ? ` (${report.fetched.join(', ')})` : ''}, reused ${report.reused.length}.`);
  return 0;
}

export function check(target: string, out: Output): number {
  const result = checkHarness(target);
  printWarnings(out, result.warnings);
  for (const e of result.errors) out.log(`❌ ${e}`);
  out.log(`📏 always-on text of ${result.plugin}: ${kib(result.alwaysOnBytes)}`);
  // In its repository, an entry's always-on rules add to the harness's (spec 2.10).
  for (const entry of result.entries) out.log(`📏 always-on text of the entry ${entry.dir} (${entry.remotes.join(', ')}): ${kib(entry.alwaysOnBytes)}`);
  if (result.errors.length > 0) return 1;
  out.log('✅ harness is valid');
  return 0;
}
