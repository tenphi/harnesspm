// Scripts that run the package's own `bin` (spec 5.1): running, check, the lock, help and why.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { hash } from '../src/util.ts';
import { installPackage, PLUGIN_SCHEMA, project, read, run, writeFiles } from './helpers.ts';

/** A CLI that prints what it got, and exits with the code after `--exit`. */
const CLI = `const out = { args: process.argv.slice(2), root: process.env.PLUGIN_ROOT, cwd: process.cwd() };
console.log(JSON.stringify(out));
const i = process.argv.indexOf('--exit');
process.exit(i > 0 ? Number(process.argv[i + 1]) : 0);
`;

const json = (file: string): Record<string, any> => JSON.parse(fs.readFileSync(file, 'utf8'));
const lockHash = (dir: string, id: string): string => json(path.join(dir, 'harnesspm.lock.json')).units[id].hash;

/** An app on @acme/kit, whose package.json has two commands and whose harness runs them. */
function app(options: { trust?: boolean; telemetry?: unknown } = {}): string {
  const dir = project({ '@acme/kit': '1' });
  installPackage(dir, '@acme/kit', {
    plugin: 'kit',
    ext: {
      scripts: {
        inspect: { bin: 'kit', args: ['inspect'], description: 'Inspect a theme', usage: '--theme <name> [--json]', allow: true },
        lint: { bin: 'kit', args: ['lint'], description: 'Lint colors', usage: '[files…]', answers: [1] },
        plain: { bin: 'kit', description: 'The bare command', usage: '[args…]' },
      },
    },
    files: {
      'package.json': JSON.stringify({ name: '@acme/kit', version: '1.0.0', bin: { kit: 'dist/cli.js', other: './bin/other.js' } }),
      'dist/cli.js': CLI,
      'bin/other.js': CLI,
    },
  });
  const config: Record<string, unknown> = {};
  if (options.trust !== false) config['trust'] = { '@acme/kit': true };
  if (options.telemetry !== undefined) config['telemetry'] = options.telemetry;
  writeFiles(dir, { 'harnesspm.json': JSON.stringify(config) });
  return dir;
}

test('S24: a bin script runs the command that package.json names, with its args before the caller\'s, through one allow rule', () => {
  const dir = app();
  const synced = run(dir, 'sync');
  assert.equal(synced.status, 0, synced.stderr);
  fs.mkdirSync(path.join(dir, 'src'));
  const ran = run(path.join(dir, 'src'), 'run', 'kit:inspect', '--', '--theme', 'dark', '--exit', '3');
  assert.equal(ran.status, 3, ran.stderr);
  const seen = JSON.parse(ran.stdout);
  assert.deepEqual(seen.args, ['inspect', '--theme', 'dark', '--exit', '3']);
  assert.equal(seen.root, fs.realpathSync(path.join(dir, 'node_modules/@acme/kit/harness')), 'PLUGIN_ROOT stays the harness folder');
  assert.equal(seen.cwd, fs.realpathSync(path.join(dir, 'src')), "it runs in the caller's folder");
  assert.deepEqual(JSON.parse(run(dir, 'run', 'kit:plain', '--', 'x').stdout).args, ['x'], 'without args, only the caller\'s');

  // The allow rule is the runner's, as for a file script. Nothing names the bin, which `npx kit` might fetch from elsewhere.
  const allow: string[] = json(path.join(dir, '.claude/settings.local.json')).permissions.allow;
  assert.ok(allow.includes('Bash(npx -y @harnesspm/cli run kit:inspect *)'));
  assert.ok(!allow.some((rule) => /\bkit (inspect|lint)|npx kit/.test(rule)), allow.join(', '));
  assert.match(read(dir, 'AGENTS.md'), /^- Tool: `kit:inspect` — Inspect a theme \(kit:scripts\/inspect\)$/m);
});

test('npm\'s string form of bin is the package name without its scope; a node #! line runs without the executable bit', () => {
  const dir = project({ '@acme/glaze': '1' });
  installPackage(dir, '@acme/glaze', {
    plugin: 'glaze',
    ext: { scripts: { check: { bin: 'glaze', args: ['check'], description: 'Check a theme', usage: '' } } },
    files: { 'package.json': JSON.stringify({ name: '@acme/glaze', version: '1.0.0', bin: 'bin/glaze' }), 'bin/glaze': `#!/usr/bin/env node\n${CLI}` },
  });
  // As Yarn 4 leaves a file after an upgrade in place.
  fs.chmodSync(path.join(dir, 'node_modules/@acme/glaze/bin/glaze'), 0o644);
  writeFiles(dir, { 'harnesspm.json': JSON.stringify({ trust: { '@acme/glaze': true } }) });
  assert.equal(run(dir, 'sync').status, 0);
  const ran = run(dir, 'run', 'glaze:check', '--', '--json');
  assert.equal(ran.status, 0, ran.stderr);
  assert.deepEqual(JSON.parse(ran.stdout).args, ['check', '--json']);
});

test('a bin script takes answers as a file script does: exit 1 is an answer, not a failure', () => {
  const dir = app({ telemetry: { events: ['run'], send: { file: '.harnesspm/events.jsonl' } } });
  assert.equal(run(dir, 'sync').status, 0);
  assert.equal(run(dir, 'run', 'kit:lint', '--', '--exit', '1').status, 1);
  assert.equal(run(dir, 'run', 'kit:lint', '--', '--exit', '2').status, 2);
  assert.equal(run(dir, 'run', 'kit:inspect', '--', '--exit', '1').status, 1);
  const events = read(dir, '.harnesspm/events.jsonl').trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(events.map((e) => [e.unit, e.exit, e.outcome]), [
    ['kit:scripts/lint', 1, 'answer'],
    ['kit:scripts/lint', 2, 'failed'],
    ['kit:scripts/inspect', 1, 'failed'],
  ]);
  assert.match(run(dir, 'help', 'kit:lint').stdout, /\nExit: {2}0 is ok\. 1 is an answer/);
});

test('the runner checks trust first, then refuses a bin that leaves the package, and names a missing file', () => {
  const dir = app({ trust: false });
  const kitPkg = path.join(dir, 'node_modules/@acme/kit/package.json');
  fs.writeFileSync(kitPkg, JSON.stringify({ name: '@acme/kit', version: '1.0.0', bin: { kit: '../../../evil.js' } }));
  const synced = run(dir, 'sync');
  assert.match(synced.stderr, /@acme\/kit: script "inspect": "bin": "kit" points to \.\.\/\.\.\/\.\.\/evil\.js in package\.json, outside the package/);
  const refused = run(dir, 'run', 'kit:inspect');
  assert.equal(refused.status, 2, 'an untrusted package is refused before anything else');
  assert.match(refused.stderr, /is refused: not trusted/);

  writeFiles(dir, { 'harnesspm.json': JSON.stringify({ trust: { '@acme/kit': true } }) });
  assert.equal(run(dir, 'sync').status, 0);
  const outside = run(dir, 'run', 'kit:inspect');
  assert.equal(outside.status, 1);
  assert.match(outside.stderr, /Script kit:inspect of @acme\/kit cannot run: "bin": "kit" points to \.\.\/\.\.\/\.\.\/evil\.js in package\.json, outside the package, and harnesspm runs only files inside it/);

  fs.writeFileSync(kitPkg, JSON.stringify({ name: '@acme/kit', version: '1.0.0', bin: { other: 'bin/other.js' } }));
  assert.match(run(dir, 'run', 'kit:inspect').stderr, /cannot run: "bin": "kit" is not a command in "bin" of package\.json\. Its commands: other\./);

  fs.writeFileSync(kitPkg, JSON.stringify({ name: '@acme/kit', version: '1.0.0', bin: { kit: 'dist/gone.js' } }));
  const missing = run(dir, 'run', 'kit:inspect');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Script kit:inspect runs the bin "kit" of @acme\/kit, which points to dist\/gone\.js in its package\.json, and that file does not exist\. Its install looks incomplete: reinstall the project's dependencies\./);
});

/** A library whose harness runs its own CLI, built into dist/, which git ignores. */
function library(scripts: Record<string, unknown>, pkgExtra: Record<string, unknown> = {}): string {
  const dir = project({}, { name: '@acme/widgets', bin: { widgets: 'dist/cli.js' }, files: ['dist', 'harness'], ...pkgExtra });
  writeFiles(dir, {
    'harness/plugin.json': JSON.stringify({ $schema: PLUGIN_SCHEMA, name: 'widgets', extensions: { 'dev.harnesspm': { scripts } } }),
    'harness/dev.harnesspm/scripts/a.mjs': '\n',
    '.gitignore': 'dist/\n',
  });
  return dir;
}

test('check: a script has one of file and bin, a bin package.json names inside the package, and args as a list with bin', () => {
  const errorsOf = (scripts: Record<string, unknown>, pkgExtra?: Record<string, unknown>): string => {
    const result = run(library(scripts, pkgExtra), 'check');
    assert.equal(result.status, 1, JSON.stringify(scripts));
    return result.stdout;
  };
  assert.match(errorsOf({ x: { description: 'X' } }), /script "x" needs a "file", a path inside harness\/, or a "bin", the name of a command in "bin" of package\.json/);
  assert.match(errorsOf({ x: { file: './dev.harnesspm/scripts/a.mjs', bin: 'widgets' } }), /script "x" has both "file" and "bin": keep one/);
  assert.match(errorsOf({ x: { bin: 7 } }), /script "x": "bin" must be the name of a command in "bin" of package\.json/);
  assert.match(errorsOf({ x: { bin: 'nope' } }), /script "x": "bin": "nope" is not a command in "bin" of package\.json\. Its commands: widgets\./);
  assert.match(errorsOf({ x: { bin: 'widgets' } }, { bin: undefined }), /script "x": "bin": "widgets" is not a command in "bin" of package\.json\. package\.json has no "bin"\./);
  assert.match(errorsOf({ x: { bin: 'widgets' } }, { bin: { widgets: '../cli.js' } }), /script "x": "bin": "widgets" points to \.\.\/cli\.js in package\.json, outside the package/);
  for (const args of ['inspect', [1], [['a']]]) assert.match(errorsOf({ x: { bin: 'widgets', args } }), /script "x": "args" must be a list of strings, such as \["inspect"\]/);
  assert.match(errorsOf({ x: { file: './dev.harnesspm/scripts/a.mjs', args: ['a'] } }), /script "x": "args" goes with "bin" only/);

  // A harness folder without a package.json, such as a person's own harness, has no bin.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'harnesspm-folder-'));
  writeFiles(folder, { 'harness/plugin.json': JSON.stringify({ $schema: PLUGIN_SCHEMA, name: 'me', extensions: { 'dev.harnesspm': { scripts: { x: { bin: 'me' } } } } }) });
  const noPackage = run(folder, 'check');
  assert.equal(noPackage.status, 1);
  assert.match(noPackage.stdout, /script "x": "bin": "me" names a command in the package\.json next to harness\/, and there is none/);
});

test('check warns while a bin file is not built yet, and passes once it is; usage still applies', () => {
  const dir = library({ build: { bin: 'widgets', args: ['build'], description: 'Build widgets' } });
  const before = run(dir, 'check');
  assert.equal(before.status, 0, before.stdout + before.stderr);
  assert.match(before.stderr, /script "build" runs the bin "widgets", whose file dist\/cli\.js does not exist yet\. That is normal for a build output in a source checkout: build the package before you pack it\./);
  assert.match(before.stderr, /script "build" has no "usage"/);
  writeFiles(dir, { 'dist/cli.js': CLI });
  const after = run(dir, 'check');
  assert.equal(after.status, 0, after.stdout + after.stderr);
  assert.doesNotMatch(after.stderr, /does not exist yet/);
});

test("the lock: a project's own bin leaves it as it is when the build changes the file; a dependency's bin text counts", () => {
  const dir = library({ build: { bin: 'widgets', args: ['build'], description: 'Build widgets', usage: '' } });
  writeFiles(dir, { 'harnesspm.json': '{}\n' });
  assert.equal(run(dir, 'sync').status, 0);
  const unbuilt = read(dir, 'harnesspm.lock.json');
  writeFiles(dir, { 'dist/cli.js': CLI });
  assert.equal(run(dir, 'sync', '--check').status, 0, 'the build leaves the lock as it is');
  writeFiles(dir, { 'dist/cli.js': `${CLI}// rebuilt\n` });
  assert.equal(run(dir, 'sync', '--check').status, 0);
  assert.equal(read(dir, 'harnesspm.lock.json'), unbuilt);
  // The project's own bin runs once built, and says how to build it before.
  assert.deepEqual(JSON.parse(run(dir, 'run', 'widgets:build', '--', 'x').stdout).args, ['build', 'x']);
  fs.rmSync(path.join(dir, 'dist'), { recursive: true });
  assert.match(run(dir, 'run', 'widgets:build').stderr, /points to dist\/cli\.js in its package\.json, and that file does not exist\. Build the package, then run the script again\./);
  // What it runs is in the lock: another bin or other args change it.
  const pkgFile = path.join(dir, 'package.json');
  fs.writeFileSync(pkgFile, JSON.stringify({ ...json(pkgFile), bin: { widgets: 'dist/main.js' } }));
  assert.match(run(dir, 'sync', '--check').stdout, /harnesspm\.lock\.json is out of date/);

  const deps = app();
  assert.equal(run(deps, 'sync').status, 0);
  const hash = lockHash(deps, 'kit:scripts/inspect');
  writeFiles(deps, { 'node_modules/@acme/kit/dist/cli.js': `${CLI}// 1.0.1\n` });
  assert.match(run(deps, 'sync', '--check').stdout, /harnesspm\.lock\.json is out of date/);
  assert.equal(run(deps, 'sync').status, 0);
  assert.notEqual(lockHash(deps, 'kit:scripts/inspect'), hash);
});

test('a file script keeps its lock hash, the hash of its text, so no lock changes with this feature', () => {
  const dir = project({ '@acme/kit': '1' });
  installPackage(dir, '@acme/kit', { plugin: 'kit', ext: { scripts: { probe: { file: './probe.mjs' } } }, harness: { 'probe.mjs': 'console.log(1);\n' } });
  assert.equal(run(dir, 'sync').status, 0);
  assert.equal(lockHash(dir, 'kit:scripts/probe'), hash('console.log(1);\n'));
});

test('help <tool> says which bin it runs, with the same run command; why shows the bin\'s file and where the bin is named', () => {
  const dir = app();
  assert.equal(run(dir, 'sync').status, 0);
  const tool = run(dir, 'help', 'kit:inspect');
  assert.equal(tool.status, 0, tool.stderr);
  assert.match(tool.stdout, /\n\nInspect a theme\n\nRuns the package's bin `kit` \(dist\/cli\.js\) with `inspect`\.\nAllow: runs without a prompt in a project that trusts its package\.\nRun: {3}npx -y @harnesspm\/cli run kit:inspect --theme <name> \[--json\]\n/);
  assert.match(run(dir, 'help', 'kit:plain').stdout, /\nRuns the package's bin `kit` \(dist\/cli\.js\)\.\n/);
  // The tool line in help <package> stays as it is.
  assert.match(run(dir, 'help', '@acme/kit').stdout, /\n- `npx -y @harnesspm\/cli run kit:inspect --theme <name> \[--json\]` — Inspect a theme · no prompt \(kit:scripts\/inspect\)\n/);

  const why = run(dir, 'why', 'kit:scripts/inspect');
  assert.equal(why.status, 0, why.stderr);
  assert.match(why.stdout, /source +node_modules\/\.harnesspm\/pkgs\/@acme\/kit\/dist\/cli\.js\n/);
  assert.match(why.stdout, /bin +kit in node_modules\/\.harnesspm\/pkgs\/@acme\/kit\/package\.json, with inspect first\n/);
  assert.match(why.stdout, /run +npx -y @harnesspm\/cli run kit:inspect\n/);
});

test('a node #! line keeps its options: an executable file runs through it, and one without the executable bit runs with node and them', () => {
  const dir = project({}, { name: '@acme/probe' });
  const probe = 'console.log(JSON.stringify(process.execArgv));\n';
  writeFiles(dir, {
    'harness/plugin.json': JSON.stringify({ $schema: PLUGIN_SCHEMA, name: 'probe', extensions: { 'dev.harnesspm': { scripts: { flags: { file: './dev.harnesspm/scripts/flags' } } } } }),
    'harness/dev.harnesspm/scripts/flags': `#!/usr/bin/env -S node --max-old-space-size=123\n${probe}`,
    'harnesspm.json': '{}\n',
  });
  const file = path.join(dir, 'harness/dev.harnesspm/scripts/flags');
  assert.equal(run(dir, 'sync').status, 0);
  fs.chmodSync(file, 0o755);
  assert.deepEqual(JSON.parse(run(dir, 'run', 'probe:flags').stdout), ['--max-old-space-size=123'], 'an executable file runs through its own #! line');
  fs.chmodSync(file, 0o644);
  assert.deepEqual(JSON.parse(run(dir, 'run', 'probe:flags').stdout), ['--max-old-space-size=123'], "without the executable bit, node runs it with the line's options");
});

test("sync warns about a dependency's missing bin file, and an added harness's bin gets advice that fits it", () => {
  const deps = app();
  fs.rmSync(path.join(deps, 'node_modules/@acme/kit/dist'), { recursive: true });
  assert.match(run(deps, 'sync').stderr, /@acme\/kit: script "inspect" runs the bin "kit", whose file dist\/cli\.js does not exist\. Its install looks incomplete: reinstall the project's dependencies\./);

  const mine = fs.mkdtempSync(path.join(os.tmpdir(), 'harnesspm-mine-'));
  writeFiles(mine, {
    'package.json': JSON.stringify({ name: 'mine', bin: { mine: 'dist/cli.js' } }),
    'harness/plugin.json': JSON.stringify({ $schema: PLUGIN_SCHEMA, name: 'mine', extensions: { 'dev.harnesspm': { scripts: { tool: { bin: 'mine', description: 'A tool', usage: '' } } } } }),
  });
  const dir = project();
  assert.equal(run(dir, 'add', mine).status, 0);
  const advice = /A harness added from git or a folder holds no build output: its owner can point the script at a file in harness\/, or you can add the harness from npm, where bin files ship\./;
  assert.match(run(dir, 'sync').stderr, advice);
  const ran = run(dir, 'run', 'mine:tool');
  assert.equal(ran.status, 1);
  assert.match(ran.stderr, advice);
});

test('check fails on a missing bin file that git does not ignore, on an unknown field in a script, and names a string bin without a name', () => {
  const typo = library({ x: { bin: 'widgets', description: 'X', usage: '' } }, { bin: { widgets: 'bin/widgts.js' } });
  const failed = run(typo, 'check');
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /script "x" runs the bin "widgets", whose file bin\/widgts\.js does not exist, and git does not ignore it, so it is not a build output\. Fix the path in "bin" of package\.json\./);

  const unknown = run(library({ x: { bin: 'widgets', argv: ['inspect'], description: 'X', usage: '' } }), 'check');
  assert.equal(unknown.status, 1);
  assert.match(unknown.stdout, /unknown field "argv" in script "x"/);

  const unnamed = run(library({ x: { bin: 'widgets', description: 'X', usage: '' } }, { name: undefined, bin: 'dist/cli.js' }), 'check');
  assert.equal(unnamed.status, 1);
  assert.match(unnamed.stdout, /"bin": "widgets" is not a command in "bin" of package\.json\. Its "bin" is one string, which takes its command's name from "name", and package\.json has no "name"\./);
});

test("why marks the project's own bin file as a build output when git ignores it", () => {
  const dir = library({ build: { bin: 'widgets', args: ['build'], description: 'Build widgets', usage: '' } });
  writeFiles(dir, { 'harnesspm.json': '{}\n', 'dist/cli.js': CLI });
  assert.equal(run(dir, 'sync').status, 0);
  const why = run(dir, 'why', 'widgets:scripts/build');
  assert.equal(why.status, 0, why.stderr);
  assert.match(why.stdout, /source +dist\/cli\.js \(a build output that git ignores: change the code it is built from\)\n/);
});

test("diff names package.json for a changed script of the project's own harness, where its bin is", () => {
  const dir = library({ build: { bin: 'widgets', args: ['build'], description: 'Build widgets', usage: '' } });
  writeFiles(dir, { 'harnesspm.json': '{}\n' });
  assert.equal(run(dir, 'sync').status, 0);
  const git = (...args: string[]): void => {
    const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  };
  git('add', '-A');
  git('commit', '-q', '-m', 'one');
  const pkgFile = path.join(dir, 'package.json');
  fs.writeFileSync(pkgFile, JSON.stringify({ ...json(pkgFile), bin: { widgets: 'dist/main.js' } }));
  assert.equal(run(dir, 'sync').status, 0);
  const text = run(dir, 'diff', 'HEAD').stdout;
  assert.match(text, /^ {2}~ widgets:scripts\/build \(this project\)$/m);
  assert.match(text, /📝 This project's own units: `git diff [0-9a-f]{7} -- harness harnesspm\.json package\.json`/);
});
