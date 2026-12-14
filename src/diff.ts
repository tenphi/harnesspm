// harnesspm diff: what changed in the harness since a reviewed commit (spec 10.1, 13.9).
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { CONFIG_FILE, configFrom, emptyConfig, readConfig, type ImplicitUse, type ProjectConfig } from './config.ts';
import { discoverExecUnits } from './exec-units.ts';
import { download, locateLocked } from './fetch.ts';
import { buildLock, LOCK_FILE, packageManagerLock, readLock, type Lock, type LockPackage } from './lock.ts';
import { discoverUnits, loadHarnessPackage, loadImplicitPackage, NS, type HarnessPackage } from './manifest.ts';
import { resolve } from './resolve.ts';
import { HarnessError, NPX_ANY, isDir, isFile, isRecord, relPosix } from './util.ts';

export interface DiffReport {
  /** The commit compared with, and how it was found, such as "merge base with origin/main". */
  base: string;
  label: string;
  /** Report lines, then the text diffs. Empty when nothing changed. */
  lines: string[];
  warnings: string[];
}

const KINDS_WITH_CODE = new Set(['scripts', 'hooks', 'mcp', 'permissions', 'agents']);

function git(cwd: string, ...args: string[]): string | undefined {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return result.status === 0 ? result.stdout : undefined;
}

/** The commit to compare with: `ref`, or where HEAD meets the remote default branch, as for the reviewed state (spec 6.2). */
function findBase(projectDir: string, ref: string | undefined): { base: string; label: string } {
  if (git(projectDir, 'rev-parse', '--git-dir') === undefined) throw new HarnessError('diff compares with a git commit, and this project is not in a git repository.');
  if (ref !== undefined) {
    const base = git(projectDir, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`)?.trim();
    if (base === undefined) throw new HarnessError(`${ref} is not a commit here. Name a branch, a tag or a commit, such as \`${NPX_ANY} diff main\`.`);
    return { base, label: ref };
  }
  const branch = git(projectDir, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD')?.trim();
  if (branch === undefined) throw new HarnessError(`origin/HEAD is not set. Name a ref, such as \`${NPX_ANY} diff main\`, or set it with \`git remote set-head origin --auto\`.`);
  const base = git(projectDir, 'merge-base', 'HEAD', branch)?.trim();
  if (base === undefined) throw new HarnessError(`HEAD has no commit in common with ${branch}. Name a ref, such as \`${NPX_ANY} diff main\`.`);
  return { base, label: `merge base with ${branch}` };
}

/** A file of the project as it is at `base`, or undefined when it is not there. */
function fileAt(projectDir: string, base: string, rel: string): string | undefined {
  return git(projectDir, 'show', `${base}:./${rel}`);
}

function lockFrom(text: string | undefined, where: string): Lock | undefined {
  if (text === undefined) return undefined;
  try {
    const raw = JSON.parse(text) as unknown;
    if (isRecord(raw) && raw['lockfileVersion'] === 1) return raw as unknown as Lock;
  } catch {
    // Reported below.
  }
  throw new HarnessError(`${LOCK_FILE} at ${where} is not a lock that harnesspm reads`);
}

/** The files of each unit of a package, by unit ID. Hooks, MCP servers and permissions show their whole file. */
function unitFiles(pkg: HarnessPackage): Map<string, string[]> {
  const files = new Map<string, string[]>();
  const units = discoverUnits(pkg, new Set());
  for (const rule of units.rules) files.set(rule.id, [rule.file]);
  for (const skill of units.skills) files.set(skill.id, walk(skill.dir));
  if (units.docs) {
    const { id, dir, file } = units.docs;
    files.set(id, file !== undefined ? [file] : walk(dir).filter((f) => /\.mdx?$/.test(f) || path.basename(f) === 'llms.txt'));
  }
  const exec = discoverExecUnits(pkg, []);
  // A bin script shows the file its bin points to.
  for (const script of exec.scripts) files.set(script.id, script.binProblem === undefined && isFile(script.file) ? [script.file] : []);
  for (const hook of exec.hooks) files.set(hook.id, [path.join(pkg.harnessDir, NS, 'hooks.json')]);
  for (const server of exec.mcp) files.set(server.id, [path.join(pkg.harnessDir, 'mcp.json')]);
  if (exec.permissions) files.set(exec.permissions.id, [path.join(pkg.harnessDir, NS, 'permissions.json')]);
  for (const agent of exec.agents) files.set(agent.id, [agent.file]);
  return files;
}

function walk(dir: string): string[] {
  if (!isDir(dir)) return [];
  const found: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walk(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

function loadPackage(dir: string, entry: LockPackage, use: ImplicitUse | undefined): HarnessPackage | undefined {
  if (entry.implicit) return loadImplicitPackage(dir, use ?? { skills: true });
  return loadHarnessPackage(dir, 'dependencies');
}

/** Copies the files of `ids` into `<root>/<label>/`, at their paths in the package. */
function copyUnits(pkg: HarnessPackage | undefined, ids: string[], root: string, label: string): void {
  fs.mkdirSync(path.join(root, label), { recursive: true });
  if (!pkg) return;
  const byId = unitFiles(pkg);
  for (const id of ids) {
    for (const file of byId.get(id) ?? []) {
      const rel = relPosix(pkg.dir, file);
      if (rel.startsWith('..')) continue;
      const target = path.join(root, label, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(file, target);
    }
  }
}

/** A unified diff of two folders, labelled by their paths, as `git diff --no-index` writes it. */
function textDiff(root: string, before: string, after: string): string {
  const result = spawnSync('git', ['diff', '--no-index', '--no-color', '--no-prefix', '--no-renames', before, after], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0 && result.status !== 1) throw new HarnessError(`git diff failed: ${result.stderr.trim()}`);
  return result.stdout.trimEnd();
}

const pluginOf = (id: string): string => id.slice(0, id.indexOf(':'));

/** Unit IDs by package name, through the plugin names in the lock. */
function packageOfUnit(lock: Lock | undefined): (id: string) => string | undefined {
  const byPlugin = new Map<string, string>();
  for (const [name, entry] of Object.entries(lock?.packages ?? {})) if (!byPlugin.has(entry.plugin)) byPlugin.set(entry.plugin, name);
  return (id) => byPlugin.get(pluginOf(id));
}

/**
 * Compares the harness in the lock at `base` with the lock in this folder: packages, units, and a text diff of each unit
 * that a new version of a package changed. Old versions come from the tarball URL and integrity that the locks at
 * `base` record, harnesspm's or the package manager's, the way `fetch` downloads them, and never run.
 */
export function diffHarness(projectDir: string, ref: string | undefined): DiffReport {
  const { base, label } = findBase(projectDir, ref);
  const short = base.slice(0, 7);
  const warnings: string[] = [];
  const before = lockFrom(fileAt(projectDir, base, LOCK_FILE), short);
  const after = readLock(projectDir);
  if (!after) throw new HarnessError(`No ${LOCK_FILE} here. Run \`${NPX_ANY} sync\` first.`);
  if (!before) warnings.push(`${short} has no ${LOCK_FILE}, so every package and unit is new`);
  let config: ProjectConfig;
  try {
    config = readConfig(projectDir);
  } catch {
    config = emptyConfig();
  }
  let oldConfig: ProjectConfig | undefined;
  try {
    const text = fileAt(projectDir, base, CONFIG_FILE);
    oldConfig = text !== undefined ? configFrom(JSON.parse(text), `${CONFIG_FILE} at ${short}`) : undefined;
  } catch {
    oldConfig = undefined;
  }
  staleLockWarning(projectDir, after, warnings);

  const oldPackages = before?.packages ?? {};
  const newPackages = after.packages;
  const lines: string[] = [];

  // Packages: versions, added and removed. The project's own harness is not a package here: git shows its changes.
  const packageLines: string[] = [];
  const names = [...new Set([...Object.keys(oldPackages), ...Object.keys(newPackages)])].sort();
  for (const name of names) {
    const was = oldPackages[name];
    const now = newPackages[name];
    if (was?.project || now?.project) continue;
    if (was && now && was.version !== now.version) packageLines.push(`  ~ ${name} ${was.version} → ${now.version}`);
    else if (!was && now) packageLines.push(`  + ${name} ${now.version}${now.implicit ? ' (no harness)' : ''}`);
    else if (was && !now) packageLines.push(`  - ${name} ${was.version}`);
  }

  // Units, by their hashes in the two locks.
  const oldOwner = packageOfUnit(before);
  const newOwner = packageOfUnit(after);
  const oldUnits = before?.units ?? {};
  const newUnits = after.units;
  const ids = [...new Set([...Object.keys(oldUnits), ...Object.keys(newUnits)])].sort();
  const unitLines: string[] = [];
  /** Units to show as text, by package name. */
  const toShow = new Map<string, string[]>();
  const projectChanged: string[] = [];
  let projectScripts = false;
  const codeChanged = new Map<string, string[]>();
  for (const id of ids) {
    const was = oldUnits[id];
    const now = newUnits[id];
    if (was && now && was.hash === now.hash) continue;
    const name = (now ? newOwner(id) : undefined) ?? oldOwner(id);
    const oldEntry = name !== undefined ? oldPackages[name] : undefined;
    const newEntry = name !== undefined ? newPackages[name] : undefined;
    const sign = !was ? '+' : !now ? '-' : '~';
    let where: string;
    if (name === undefined) where = '';
    else if (oldEntry?.project || newEntry?.project) {
      where = ' (this project)';
      projectChanged.push(id);
      // A script that runs a bin changes with package.json too.
      if ((now ?? was)!.kind === 'scripts') projectScripts = true;
    } else if (oldEntry && newEntry && oldEntry.version === newEntry.version) where = ` (${name} ${newEntry.version}, the same version: this project's files changed it)`;
    else if (oldEntry && newEntry) {
      where = ` (${name} ${oldEntry.version} → ${newEntry.version})`;
      toShow.set(name, [...(toShow.get(name) ?? []), id]);
    } else where = ` (${name} ${(newEntry ?? oldEntry)?.version})`;
    unitLines.push(`  ${sign} ${id}${where}`);
    const kind = (now ?? was)!.kind;
    if (now && name !== undefined && KINDS_WITH_CODE.has(kind) && !newEntry?.project) codeChanged.set(name, [...(codeChanged.get(name) ?? []), id]);
  }

  if (packageLines.length === 0 && unitLines.length === 0) return { base, label, lines: [], warnings };
  if (packageLines.length > 0) lines.push('📦 Packages', ...packageLines, '');
  if (unitLines.length > 0) lines.push('🧩 Units', ...unitLines, '');
  if (projectChanged.length > 0) {
    const folders = ['harness', 'harnesspm/patches', CONFIG_FILE, ...(projectScripts ? ['package.json'] : [])].filter((rel) => fs.existsSync(path.join(projectDir, rel)));
    lines.push(`📝 This project's own units: \`git diff ${short} -- ${folders.join(' ')}\``, '');
  }

  // What runs: a trusted package's changed tools run without a person's approval; a pinned one waits for `approve`.
  const trustLines: string[] = [];
  for (const [name, changed] of codeChanged) {
    const trust = config.trust[name];
    if (trust === true) trustLines.push(`  ${name} is trusted, so the changed ${changed.join(', ')} run${changed.length === 1 ? 's' : ''} without a person's approval`);
    else if (trust === 'pin') trustLines.push(`  ${name} is pinned: its new version runs after \`${NPX_ANY} approve ${name}\``);
  }
  if (trustLines.length > 0) lines.push('🔐 Trust', ...trustLines, '');

  // Text diffs of the units that new versions changed.
  if (toShow.size > 0) {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'harnesspm-diff-'));
    try {
      const located = locateLocked(projectDir)?.located ?? new Map<string, string>();
      // The old version is in the package manager's lockfile as it was at the base, the new one in the lockfile here.
      const lookupOld = packageManagerLock(projectDir, (rel) => fileAt(projectDir, base, rel));
      const lookupNew = packageManagerLock(projectDir);
      const fetchTo = (name: string, entry: LockPackage, folder: string, lookup: typeof lookupNew, where: string): string | undefined => {
        if (entry.resolved?.startsWith('file:') && !entry.resolved.endsWith('.tgz')) {
          warnings.push(`${name} ${entry.version}: it comes from a folder, not a tarball, so its old text is not shown`);
          return undefined;
        }
        const found = entry.integrity === undefined ? lookup(name, entry.version!) : {};
        const integrity = entry.integrity ?? found.integrity;
        if (integrity === undefined) warnings.push(`${name} ${entry.version}: no integrity in ${LOCK_FILE} or the package manager's lockfile ${where}, so the download is not checked`);
        const target = path.join(work, 'packages', folder);
        try {
          download(projectDir, name, entry.resolved ?? found.resolved ?? `${name}@${entry.version}`, integrity, target);
          return target;
        } catch (error) {
          warnings.push(`${name} ${entry.version}: ${error instanceof Error ? error.message : String(error)}. Its text is not shown.`);
          return undefined;
        }
      };
      for (const [name, changed] of toShow) {
        const was = oldPackages[name]!;
        const now = newPackages[name]!;
        const oldDir = fetchTo(name, was, `old/${name}`, lookupOld, `at ${short}`);
        const newDir = located.get(name) ?? fetchTo(name, now, `new/${name}`, lookupNew, 'here');
        if (oldDir === undefined || newDir === undefined) continue;
        const oldPkg = loadPackage(oldDir, was, oldConfig?.implicit[name] ?? config.implicit[name]);
        const newPkg = loadPackage(newDir, now, config.implicit[name]);
        const root = path.join(work, 'text');
        const a = `${name}@${was.version}`;
        const b = `${name}@${now.version}`;
        copyUnits(oldPkg, changed, root, a);
        copyUnits(newPkg, changed, root, b);
        const text = textDiff(root, a, b);
        if (text !== '') lines.push(`📄 ${name} ${was.version} → ${now.version}`, '', text, '');
      }
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  }
  while (lines.at(-1) === '') lines.pop();
  return { base, label, lines, warnings };
}

/** When the installed packages give other packages or units than the lock in this folder, the diff reads an old lock: say so. */
function staleLockWarning(projectDir: string, lock: Lock, warnings: string[]): void {
  if (!isDir(path.join(projectDir, 'node_modules'))) return;
  try {
    const expected = buildLock(resolve(projectDir), lock);
    const versions = (l: Lock): string => JSON.stringify([Object.entries(l.packages).map(([name, entry]) => [name, entry.version]), l.units]);
    if (versions(expected) !== versions(lock)) warnings.push(`${LOCK_FILE} does not match the installed packages, so this compares the lock as it is. Run \`${NPX_ANY} sync\` first to include them.`);
  } catch {
    // A project that does not resolve has other problems, which `status` reports.
  }
}
