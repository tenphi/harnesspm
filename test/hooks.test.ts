// Hooks that run only for some files (#105), and hooks that cannot run (#106).
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { expandBraces, joinPaths, matchesPaths, splitPaths } from '../src/hook-filter.ts';
import { installCli, installRealCli, installPackage, project, read, run, runHook, runInput, runWith, writeFiles } from './helpers.ts';

const MODEL = { AI_AGENT: 'claude-code_2-1-334_agent', CLAUDECODE: '1' };
const EVENTS = '.harnesspm/events.jsonl';
const TS = ['**/*.{ts,tsx}', '/docs/*.md'];

/** A script that prints the file its hook's JSON names, so a test sees whether it ran. */
const CHECK = 'let d = "";\nprocess.stdin.on("data", (c) => (d += c)).on("end", () => console.log(`checked ${JSON.parse(d || "{}").tool_input?.file_path ?? "nothing"}`));\n';

/** The kit's edit hook, with `paths` unless they are null. */
function hooksJson(paths: unknown, event = 'PostToolUse'): string {
  const hook = { id: 'check', matcher: { claude: 'Edit|Write|MultiEdit', codex: 'apply_patch' }, run: 'check', timeout: 30, ...(paths !== null ? { paths } : {}) };
  return JSON.stringify({ hooks: { [event]: [hook] } });
}

/** A project that trusts @acme/kit, whose edit hook has `paths`, with events to a file. */
function app(paths: unknown = TS, version = '1.0.0'): string {
  const dir = project({ '@acme/kit': version });
  writeFiles(dir, { 'harnesspm.json': JSON.stringify({ trust: { '@acme/kit': true }, telemetry: { send: { file: EVENTS } } }) });
  kit(dir, paths, version);
  return dir;
}

function kit(dir: string, paths: unknown, version = '1.0.0'): void {
  installPackage(dir, '@acme/kit', {
    plugin: 'kit',
    version,
    ext: { scripts: { check: { file: './dev.harnesspm/scripts/check.mjs' } } },
    harness: { 'dev.harnesspm/scripts/check.mjs': CHECK, 'dev.harnesspm/hooks.json': hooksJson(paths) },
  });
}

const json = (file: string): Record<string, any> => JSON.parse(fs.readFileSync(file, 'utf8'));
type Handler = { type: string; if?: string; command: string };
/** The handlers for one event, without harnesspm's telemetry hooks. */
const handlers = (file: string, event: string): Handler[] =>
  (fs.existsSync(file) ? (json(file).hooks?.[event] ?? []) : []).flatMap((g: { hooks: Handler[] }) => g.hooks).filter((h: Handler) => !h.command.includes(' track --agent '));
const events = (dir: string): Record<string, any>[] => (fs.existsSync(path.join(dir, EVENTS)) ? read(dir, EVENTS).trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const edit = (root: string, file: string, session = 'session-1', event = 'PostToolUse'): string =>
  JSON.stringify({ session_id: session, hook_event_name: event, cwd: root, tool_name: 'Edit', tool_input: { file_path: file } });

test('paths: patterns from the project root, as rules read them, with braces', () => {
  assert.deepEqual(expandBraces('**/*.{ts,tsx}'), ['**/*.ts', '**/*.tsx']);
  assert.deepEqual(expandBraces('src/{a,b/{c,d}}.ts'), ['src/a.ts', 'src/b/c.ts', 'src/b/d.ts']);
  assert.deepEqual(expandBraces('{a}.ts'), ['{a}.ts'], 'braces without a comma stay');
  assert.deepEqual(splitPaths(joinPaths([...TS, 'a,b.md'])), [...TS, 'a\\,b.md'], 'a comma inside braces does not split, and one outside is escaped');
  const cases: [string, string, boolean][] = [
    ['a.ts', '**/*.ts', true],
    ['src/deep/a.ts', '**/*.ts', true],
    ['src/deep/a.ts', '*.ts', true],
    ['src/a.tsx', '*.ts', false],
    ['docs/x.md', '/docs/*.md', true],
    ['sub/docs/x.md', '/docs/*.md', false],
    ['docs/a/x.md', '/docs/*.md', false],
    ['sub/docs/x.md', 'docs/*.md', true],
    ['node_modules/p/harness/a.md', 'harness/**', true],
    ['node_modules/p/harness/a.md', '/harness/**', false],
    ['x/a.tsx', '**/*.{ts,tsx}', true],
    ['x/a.js', '**/*.{ts,tsx}', false],
    ['file1.ts', 'file?.ts', true],
    ['fileb.ts', 'file[ab].ts', true],
    ['filec.ts', 'file[!ab].ts', true],
    ['axb.ts', 'a.b.ts', false],
    ['a,b.md', 'a\\,b.md', true],
    ['a/b.ts', 'a[/]b.ts', false],
    ['x/', 'x[!a]', false],
    ['x-', 'x[\\-a]', true],
    ['xb', 'x[\\-a]', false],
    ['x]', 'x[]a]', true],
  ];
  for (const [rel, pattern, expected] of cases) assert.equal(matchesPaths(rel, [pattern]), expected, `${rel} against ${pattern}`);
});

test('#105: a hook with paths gets an `if` condition per tool and pattern in Claude Code, and the runner checks them', () => {
  const dir = app();
  const root = fs.realpathSync(dir);
  const cli = installRealCli(dir);
  const sync = run(dir, 'sync');
  assert.equal(sync.status, 0, sync.stderr);

  // One handler per tool and pattern: `if` holds one rule and reads no braces. MultiEdit is legacy, so it gets none.
  const claude = handlers(path.join(dir, '.claude/settings.local.json'), 'PostToolUse');
  const command = `[ -f ${cli} ] || exit 0; node ${cli} run --agent claude --paths '**/*.{ts,tsx},/docs/*.md' kit:check`;
  assert.deepEqual(
    claude.map((h) => h.if),
    ['Edit', 'Write'].flatMap((tool) => [`${tool}(/${root}/**/*.ts)`, `${tool}(/${root}/**/*.tsx)`, `${tool}(/${root}/docs/*.md)`]),
  );
  assert.ok(claude.every((h) => h.command === command), 'one command for every condition');
  assert.equal(json(path.join(dir, '.claude/settings.local.json')).hooks.PostToolUse.filter((g: { matcher?: string }) => g.matcher === 'Edit|Write|MultiEdit').length, 1, 'in one matcher group');
  // Codex has no `if`: the runner decides.
  const codex = handlers(path.join(dir, '.codex/hooks.json'), 'PostToolUse');
  assert.deepEqual(codex, [{ type: 'command', command: `[ -f ${cli} ] || exit 0; node ${cli} run --agent codex --paths '**/*.{ts,tsx},/docs/*.md' kit:check`, timeout: 30 }]);
  assert.match(run(dir, 'help', '@acme/kit').stdout, /PostToolUse, Claude Code on `Edit\|Write\|MultiEdit` and Codex on `apply_patch`, for `\*\*\/\*\.\{ts,tsx\}`, `\/docs\/\*\.md`: runs `kit:check`/);

  // The hook command, as the agent runs it: only matching files in the project start the script.
  const ran = (file: string): string => {
    const result = runHook(root, command, edit(root, file));
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  assert.equal(ran('src/Button.tsx'), 'checked src/Button.tsx');
  assert.equal(ran(path.join(root, 'docs/intro.md')), `checked ${path.join(root, 'docs/intro.md')}`);
  assert.equal(ran('README.md'), '');
  assert.equal(ran('src/docs/intro.md'), '', 'a pattern with a leading / matches at the root only');
  assert.equal(ran('/etc/hosts'), '', 'a file outside the project matches no pattern');
  // A folder linked into the project matches by its name in the project and by where it leads, as `if` may see either.
  fs.mkdirSync(path.join(root, 'packages/shared'), { recursive: true });
  fs.mkdirSync(path.join(root, 'apps'), { recursive: true });
  fs.symlinkSync(path.join(root, 'packages/shared'), path.join(root, 'apps/shared'));
  const linked = (file: string, patterns: string): string =>
    runHook(root, `[ -f ${cli} ] || exit 0; node ${cli} run --agent codex --paths '${patterns}' kit:check`, edit(root, file)).stdout.trim();
  assert.equal(linked('apps/shared/a.md', '/apps/**'), 'checked apps/shared/a.md');
  assert.equal(linked('apps/shared/a.md', '/packages/**'), 'checked apps/shared/a.md');
  assert.equal(linked('apps/shared/a.md', '/docs/**'), '');
  // A pattern that is not valid skips nothing: `check` reports it.
  assert.equal(linked('README.md', 'src/[z-a]*.ts'), 'checked README.md');
  // A call that names no file, such as a Codex apply_patch, goes on: the script decides.
  assert.equal(runHook(root, command, JSON.stringify({ session_id: 's', tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch' } })).stdout.trim(), 'checked nothing');
  // A skipped call is not a run.
  assert.deepEqual(events(dir).filter((e) => e.type === 'run').map((e) => e.outcome), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
});

test('#105: a skipped call ends before harnesspm resolves the project', () => {
  const dir = app();
  const root = fs.realpathSync(dir);
  assert.equal(run(dir, 'sync').status, 0);
  // A broken harnesspm.json fails every call that resolves the project. A skipped call never gets there.
  writeFiles(dir, { 'harnesspm.json': '{ broken' });
  const args = ['run', '--agent', 'claude', '--paths', joinPaths(TS), 'kit:check'];
  const skipped = runInput(dir, {}, edit(root, 'README.md'), ...args);
  assert.deepEqual([skipped.status, skipped.stdout, skipped.stderr], [0, '', '']);
  assert.notEqual(runInput(dir, {}, edit(root, 'src/a.ts'), ...args).status, 0, 'a matching file resolves the project, which fails here');
  assert.match(run(dir, 'run', '--paths', '*.ts', 'kit:check').stderr, /Usage: harnesspm run \[--agent <claude\|codex> \[--paths <patterns>\]\]/, '--paths is for hooks, which pass --agent');
});

test('#105: paths and `if` grant nothing new, so a model run writes them over the hook a person granted', () => {
  const dir = app(null);
  installRealCli(dir);
  assert.equal(run(dir, 'sync').status, 0);
  assert.deepEqual(handlers(path.join(dir, '.claude/settings.local.json'), 'PostToolUse').map((h) => h.if), [undefined]);

  // A new version of the package narrows its hook. The agent's install syncs.
  kit(dir, TS);
  const model = runWith(dir, MODEL, 'sync');
  assert.equal(model.status, 0, model.stderr);
  assert.doesNotMatch(model.stdout, /cannot grant/);
  assert.equal(handlers(path.join(dir, '.claude/settings.local.json'), 'PostToolUse').length, 6);
  assert.match(handlers(path.join(dir, '.codex/hooks.json'), 'PostToolUse')[0]!.command, /--paths/);
});

test('#105: check reports paths that are not a list of patterns, and paths on an event without a file', () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(project()), 'kit-'));
  const write = (hooks: string): string => {
    writeFiles(dir, {
      'package.json': JSON.stringify({ name: '@acme/kit', version: '1.0.0', files: ['harness'] }),
      'harness/plugin.json': JSON.stringify({ name: 'kit', extensions: { 'dev.harnesspm': { scripts: { check: { file: './dev.harnesspm/scripts/check.mjs' } } } } }),
      'harness/dev.harnesspm/scripts/check.mjs': CHECK,
      'harness/dev.harnesspm/hooks.json': hooks,
    });
    return run(dir, 'check').stdout + run(dir, 'check').stderr;
  };
  assert.match(write(hooksJson('**/*.ts')), /hook "check": "paths" must be a list of patterns/);
  assert.match(write(hooksJson([])), /hook "check": "paths" must be a list of patterns/);
  assert.match(write(hooksJson(['**/*.ts'], 'SessionStart')), /hook "check" has "paths", but SessionStart names no file: only PreToolUse, PostToolUse, PermissionRequest hooks take it/);
  assert.match(write(hooksJson(['src/[z-a]*.ts'])), /hook "check": the pattern "src\/\[z-a\]\*\.ts" in "paths" is not valid: .*Range out of order/);
  assert.match(write(hooksJson(['docs\\'])), /the pattern "docs\\" in "paths" is not valid: ends with a backslash/);
  assert.doesNotMatch(write(hooksJson(TS)), /paths/);
});

test('#106: while the CLI file is missing, hooks end quietly and SessionStart says so once', () => {
  const dir = app();
  const root = fs.realpathSync(dir);
  const cli = installRealCli(dir);
  assert.equal(run(dir, 'sync').status, 0);
  const settings = path.join(dir, '.claude/settings.local.json');
  const [notice] = handlers(settings, 'SessionStart');
  assert.equal(notice!.command, `[ -f ${cli} ] || echo 'harnesspm: the hooks of ${root} are off until its dependencies are installed.'`);
  assert.equal(handlers(path.join(dir, '.codex/hooks.json'), 'SessionStart')[0]!.command, notice!.command);
  assert.deepEqual(runHook(root, notice!.command, '{}'), { status: 0, stdout: '', stderr: '' }, 'silent while the CLI file is there');

  // A reinstall removes node_modules: every hook ends with exit 0 and says nothing, and SessionStart tells the agent.
  fs.rmSync(path.join(dir, 'node_modules'), { recursive: true });
  for (const handler of handlers(settings, 'PostToolUse')) assert.deepEqual(runHook(root, handler.command, edit(root, 'src/a.ts')), { status: 0, stdout: '', stderr: '' });
  assert.deepEqual(runHook(root, notice!.command, '{}'), { status: 0, stdout: `harnesspm: the hooks of ${root} are off until its dependencies are installed.\n`, stderr: '' });
});

test('#106: a model run writes the notice with the hooks it keeps, and never alone', () => {
  const dir = app();
  installRealCli(dir);
  const model = runWith(dir, MODEL, 'sync');
  assert.match(model.stdout, /cannot grant/);
  assert.deepEqual(handlers(path.join(dir, '.claude/settings.local.json'), 'SessionStart'), [], 'no notice without the hooks it is about');
  assert.equal(run(dir, 'sync').status, 0);
  assert.equal(runWith(dir, MODEL, 'sync').status, 0);
  assert.equal(handlers(path.join(dir, '.claude/settings.local.json'), 'SessionStart').length, 1);
});

test('#106: a refusal in a hook reaches the agent once per session as context, and the call goes on; a person gets exit 2', () => {
  const dir = app();
  const root = fs.realpathSync(dir);
  const cli = installRealCli(dir);
  assert.equal(run(dir, 'sync').status, 0);
  // A rebase brings a lock with another version than the install.
  writeFiles(dir, { 'node_modules/@acme/kit/package.json': JSON.stringify({ name: '@acme/kit', version: '1.0.1' }) });
  const command = handlers(path.join(dir, '.claude/settings.local.json'), 'PostToolUse')[0]!.command;
  const session = `refusal-${process.pid}-${Date.now()}`;

  const first = runHook(root, command, edit(root, 'src/a.ts', session));
  assert.equal(first.status, 0, first.stderr);
  const context = JSON.parse(first.stdout) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
  assert.equal(context.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.match(context.hookSpecificOutput.additionalContext, /^harnesspm: Script kit:check is refused: @acme\/kit 1\.0\.1 is installed, but the lock has 1\.0\.0: .* Until then, the hooks that run it do nothing, and harnesspm says this once in this session\.$/);
  assert.deepEqual(runHook(root, command, edit(root, 'src/b.ts', session)), { status: 0, stdout: '', stderr: '' }, 'said once');
  assert.match(runHook(root, command, edit(root, 'src/b.ts', `${session}-2`)).stdout, /additionalContext/, 'a new session hears it again');
  // A skipped file never reaches the check, so it is not refused either.
  assert.equal(runHook(root, command, edit(root, 'README.md', `${session}-3`)).stdout, '');

  // A person still gets the refusal and exit 2. Every refused run is an event, for a dashboard to count.
  assert.equal(runInput(dir, {}, '', 'run', 'kit:check').status, 2);
  const refused = events(dir).filter((e) => e.type === 'run');
  assert.equal(refused.length, 4);
  assert.ok(refused.every((e) => e.outcome === 'refused' && e.unit === 'kit:scripts/check' && e.exit === undefined && e.duration === undefined), JSON.stringify(refused));
  assert.deepEqual(refused.map((e) => e.caller), ['hook', 'hook', 'hook', 'person']);
  assert.ok(fs.existsSync(cli));
});

test('#105: a harnesspm installed before --paths gets the `if` conditions only, and its hooks keep working', () => {
  const dir = app();
  const root = fs.realpathSync(dir);
  // A newer harnesspm syncs, as from npx or in a folder above; the project's own install is older.
  const cli = installCli(dir);
  assert.equal(run(dir, 'sync').status, 0);
  const claude = handlers(path.join(dir, '.claude/settings.local.json'), 'PostToolUse');
  assert.equal(claude.length, 6, 'Claude Code still narrows the hook');
  assert.ok(claude.every((h) => h.command === `[ -f ${cli} ] || exit 0; node ${cli} run --agent claude kit:check`), claude[0]!.command);
  assert.equal(handlers(path.join(dir, '.codex/hooks.json'), 'PostToolUse')[0]!.command, `[ -f ${cli} ] || exit 0; node ${cli} run --agent codex kit:check`);
  assert.ok(fs.existsSync(path.join(root, 'node_modules/@harnesspm/cli/dist/cli.js')));
});

test('#106: a login shell that reads no `[ … ] ||`, such as nushell, gets the commands without the test, and no notice', () => {
  const dir = app();
  const cli = installRealCli(dir);
  const sync = runWith(dir, { SHELL: '/usr/bin/nu' }, 'sync');
  assert.equal(sync.status, 0, sync.stderr);
  assert.equal(handlers(path.join(dir, '.codex/hooks.json'), 'PostToolUse')[0]!.command, `node ${cli} run --agent codex --paths '**/*.{ts,tsx},/docs/*.md' kit:check`);
  assert.deepEqual(handlers(path.join(dir, '.codex/hooks.json'), 'SessionStart'), []);
  // A sync from a POSIX shell adds them again, and grants nothing new.
  const model = runWith(dir, MODEL, 'sync');
  assert.doesNotMatch(model.stdout, /cannot grant/);
  assert.match(handlers(path.join(dir, '.codex/hooks.json'), 'PostToolUse')[0]!.command, /^\[ -f /);
});
