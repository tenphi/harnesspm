import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PATHS_SINCE } from '../src/util.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
export const PLUGIN_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';

export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

export function read(root: string, rel: string): string {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

const homes = new Map<string, string>();

/** The home folder that the CLI sees for a project, so tests never touch the real one. */
export function homeOf(dir: string): string {
  for (const [project, home] of homes) if (dir === project || dir.startsWith(project + path.sep)) return home;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harnesspm-home-'));
  homes.set(dir, home);
  return home;
}

/** A project folder with a git repository, a package.json and, unless `usesHarnesspm` is false, a harnesspm.json. */
export function project(deps: Record<string, string> = {}, extra: Record<string, unknown> = {}, usesHarnesspm = true): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harnesspm-test-'));
  homeOf(dir);
  writeFiles(dir, { 'package.json': `${JSON.stringify({ name: 'app', version: '1.0.0', devDependencies: deps, ...extra }, null, 2)}\n` });
  if (usesHarnesspm) writeFiles(dir, { 'harnesspm.json': '{}\n' });
  spawnSync('git', ['init', '-q'], { cwd: dir });
  return dir;
}

export interface PackageSpec {
  plugin: string;
  version?: string;
  ext?: Record<string, unknown>;
  /** Files inside harness/, such as "dev.harnesspm/rules/forms.md". */
  harness?: Record<string, string>;
  /** Other files in the package root, such as "docs/intro.md". */
  files?: Record<string, string>;
  repository?: string;
}

/** Writes an installed package into `<base>/node_modules/<name>`. */
export function installPackage(base: string, name: string, spec: PackageSpec): string {
  const dir = path.join(base, 'node_modules', name);
  const manifest: Record<string, unknown> = { $schema: PLUGIN_SCHEMA, name: spec.plugin };
  if (spec.ext) manifest['extensions'] = { 'dev.harnesspm': spec.ext };
  writeFiles(dir, {
    'package.json': JSON.stringify({ name, version: spec.version ?? '1.0.0', ...(spec.repository ? { repository: spec.repository } : {}) }),
    'harness/plugin.json': JSON.stringify(manifest, null, 2),
    ...Object.fromEntries(Object.entries(spec.harness ?? {}).map(([k, v]) => [`harness/${k}`, v])),
    ...(spec.files ?? {}),
  });
  return dir;
}

/**
 * Installs a stand-in for harnesspm itself in `<dir>/node_modules`, with its CLI file not executable, as Yarn 4 leaves it
 * after an upgrade in place, under `name`, which an earlier version used. Returns the CLI file's path through the project's
 * real path.
 */
export function installCli(dir: string, name = '@harnesspm/cli'): string {
  writeFiles(dir, {
    [`node_modules/${name}/package.json`]: JSON.stringify({ name, version: '0.5.1', bin: { harnesspm: 'dist/cli.js' } }),
    [`node_modules/${name}/dist/cli.js`]: '#!/usr/bin/env node\n',
  });
  fs.chmodSync(path.join(dir, `node_modules/${name}/dist/cli.js`), 0o644);
  return path.join(fs.realpathSync(dir), `node_modules/${name}/dist/cli.js`);
}

export interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

/** Runs the CLI as a person, with its own home folder. */
export function run(cwd: string, ...args: string[]): RunResult {
  return runWith(cwd, {}, ...args);
}

export function runWith(cwd: string, env: Record<string, string>, ...args: string[]): RunResult {
  return runInput(cwd, env, undefined, ...args);
}

/** Runs the CLI with `input` on stdin, as an agent's hook does. */
export function runInput(cwd: string, env: Record<string, string>, input: string | undefined, ...args: string[]): RunResult {
  return runNode(cwd, env, input, CLI, ...args);
}

/** The environment of a person's command: the test's home folder and none of the agents' or CI's markers. */
function cleanEnv(cwd: string, env: Record<string, string>): Record<string, string | undefined> {
  // `SHELL` decides whether hook commands start with a shell test (spec 5.2), so every machine writes the same ones.
  const clean: Record<string, string | undefined> = { ...process.env, CI: '', AI_AGENT: '', CLAUDECODE: '', DO_NOT_TRACK: '', HOME: homeOf(cwd), SHELL: '/bin/sh' };
  const agents = ['CODEX_CI', 'CODEX_TOOL_CALL_ID', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID', 'CODEX_SANDBOX', 'GEMINI_CLI', 'CURSOR_AGENT', 'CURSOR_EXTENSION_HOST_ROLE', 'ANTIGRAVITY_AGENT', 'AUGMENT_AGENT', 'OPENCODE_CLIENT'];
  for (const key of ['HARNESSPM_HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_REMOTE', ...agents]) delete clean[key];
  return { ...clean, ...env };
}

/** Runs a Node.js script as a person, with the test's home folder and none of the agents' or CI's markers. */
export function runNode(cwd: string, env: Record<string, string>, input: string | undefined, script: string, ...args: string[]): RunResult {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env: cleanEnv(cwd, env), ...(input !== undefined ? { input } : {}) });
  return { status: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

/** True where `script` from util-linux can give a command a terminal: Linux with util-linux installed. */
export const hasTerminal = process.platform === 'linux' && spawnSync('script', ['--version'], { encoding: 'utf8' }).status === 0;

/**
 * Runs the CLI in a terminal of its own, as a person's shell does, through `script` from util-linux. `input` is what the
 * person types, ahead of the questions; without it, nobody types and stdin stays open. Line ends come back as `\n`.
 */
export function runInTerminal(cwd: string, env: Record<string, string>, input: string | undefined, ...args: string[]): RunResult {
  const command = [process.execPath, CLI, ...args].map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(' ');
  const result = spawnSync('script', ['-qec', command, '/dev/null'], {
    cwd,
    encoding: 'utf8',
    env: cleanEnv(cwd, env),
    timeout: 30_000,
    ...(input !== undefined ? { input } : { stdio: ['ignore', 'pipe', 'pipe'] }),
  });
  const plain = (text: string | null): string => (text ?? '').replaceAll('\r', '');
  return { status: result.status ?? -1, stdout: plain(result.stdout), stderr: plain(result.stderr) };
}

/** Runs a hook's command as agents do, through `sh -c`, with its JSON on stdin. `node` is the one that runs the tests. */
export function runHook(cwd: string, command: string, input: string, env: Record<string, string> = {}): RunResult {
  const clean = cleanEnv(cwd, env);
  clean['PATH'] = `${path.dirname(process.execPath)}${path.delimiter}${clean['PATH'] ?? ''}`;
  const result = spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8', env: clean, input });
  return { status: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

/**
 * Installs harnesspm in `<dir>/node_modules` as a CLI file that runs this repository's CLI, so hook commands run end to
 * end. Its version is the first that knows `run --paths`. Returns the CLI file's path through the project's real path.
 */
export function installRealCli(dir: string, version = PATHS_SINCE): string {
  writeFiles(dir, {
    'node_modules/@harnesspm/cli/package.json': JSON.stringify({ name: '@harnesspm/cli', version, type: 'module', bin: { harnesspm: 'dist/cli.js' } }),
    'node_modules/@harnesspm/cli/dist/cli.js': `import ${JSON.stringify(new URL('../src/cli.ts', import.meta.url).href)};\n`,
  });
  return path.join(fs.realpathSync(dir), 'node_modules/@harnesspm/cli/dist/cli.js');
}

export function isLink(root: string, rel: string): boolean {
  try {
    return fs.lstatSync(path.join(root, rel)).isSymbolicLink();
  } catch {
    return false;
  }
}

export const skill = (name: string, description = `Does ${name}. Use when testing.`): string =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\nSteps for ${name}.\n`;
