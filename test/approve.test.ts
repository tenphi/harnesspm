// `harnesspm approve`: the person's step (spec 6.2). It asks about trust only at a person's terminal, never waits long,
// and refuses agents.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { hasTerminal, installPackage, project, read, run, runInput, runInTerminal, runWith, writeFiles } from './helpers.ts';

/** A project with two dependencies whose tools wait for trust: a script and a hook in each. */
function app(config: Record<string, unknown> = {}): string {
  const dir = project({ '@acme/kit': '1', '@acme/lint': '1' });
  for (const [name, plugin] of [['@acme/kit', 'kit'], ['@acme/lint', 'lint']] as const) {
    installPackage(dir, name, {
      plugin,
      ext: { scripts: { fmt: { file: './dev.harnesspm/scripts/fmt.mjs', description: `Format with ${plugin}` } } },
      harness: {
        'dev.harnesspm/scripts/fmt.mjs': 'console.log("formatted");\n',
        'dev.harnesspm/hooks.json': JSON.stringify({ hooks: { PostToolUse: [{ id: 'fmt', matcher: { claude: 'Edit' }, run: 'fmt' }] } }),
      },
    });
  }
  writeFiles(dir, { 'harnesspm.json': `${JSON.stringify({ $schema: 'https://unpkg.com/@harnesspm/cli/schema/harnesspm.schema.json', ...config }, null, 4)}\n` });
  return dir;
}

const config = (dir: string): Record<string, any> => JSON.parse(read(dir, 'harnesspm.json'));
/** The commands of the project's Claude Code hooks: harnesspm writes them only for trusted packages. */
const hooks = (dir: string): string[] => {
  const file = path.join(dir, '.claude/settings.local.json');
  const groups: { hooks: { command: string }[] }[] = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')).hooks?.PostToolUse ?? []) : [];
  return groups.flatMap((group) => group.hooks.map((hook) => hook.command)).sort();
};
const KIT_HOOK = 'npx -y @harnesspm/cli run --agent claude kit:fmt';
const LINT_HOOK = 'npx -y @harnesspm/cli run --agent claude lint:fmt';

test('approve refuses every agent it can tell, before it reads or writes anything', () => {
  const dir = app();
  const before = read(dir, 'harnesspm.json');
  const agents: Record<string, string>[] = [{ AI_AGENT: 'claude-code_2_agent' }, { CLAUDECODE: '1' }, { CODEX_CI: '1' }, { GEMINI_CLI: '1' }, { CURSOR_AGENT: '1' }, { OPENCODE_CLIENT: 'cli' }];
  for (const env of agents) {
    for (const args of [['approve'], ['approve', '@acme/kit']]) {
      const result = runWith(dir, env, ...args);
      assert.equal(result.status, 1, JSON.stringify(env));
      assert.match(result.stderr, /`harnesspm approve` is for a person\. Ask the person to run it in their own terminal\./);
    }
  }
  assert.equal(read(dir, 'harnesspm.json'), before);
});

test('approve without a terminal asks nothing and ends at once: the packages stay off', () => {
  const dir = app();
  const before = read(dir, 'harnesspm.json');
  const started = Date.now();
  // stdin is a pipe that nobody writes to, as in an agent's command.
  const result = runInput(dir, {}, '', 'approve');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(Date.now() - started < 20_000);
  assert.doesNotMatch(result.stdout, /Trust @acme/);
  assert.match(result.stdout, /  - @acme\/kit: 1 script, 1 hook \(not trusted\)\. A person runs `npx -y @harnesspm\/cli approve` in their own terminal, which asks whether to trust it, or adds "@acme\/kit": true to "trust" in harnesspm\.json\./);
  assert.equal(read(dir, 'harnesspm.json'), before);
  assert.deepEqual(hooks(dir), []);
});

test('approve <package> trusts it without a question, and --pin pins it to the installed version', () => {
  const dir = app();
  const trusted = run(dir, 'approve', '@acme/kit');
  assert.equal(trusted.status, 0, trusted.stderr);
  assert.match(trusted.stdout, /^✅ trusted @acme\/kit in harnesspm\.json\n/);
  // The other fields, their order and the file's indent stay as they were.
  assert.equal(read(dir, 'harnesspm.json'), `{\n    "$schema": "https://unpkg.com/@harnesspm/cli/schema/harnesspm.schema.json",\n    "trust": {\n        "@acme/kit": true\n    }\n}\n`);
  assert.deepEqual(hooks(dir), [KIT_HOOK]);

  const pinned = run(dir, 'approve', '@acme/lint', '--pin');
  assert.equal(pinned.status, 0, pinned.stderr);
  assert.match(pinned.stdout, /✅ trusted @acme\/lint in harnesspm\.json \("pin": this version only\)\n✅ approved @acme\/lint 1\.0\.0\n/);
  assert.deepEqual(config(dir)['trust'], { '@acme/kit': true, '@acme/lint': 'pin' });
  assert.equal(JSON.parse(read(dir, 'harnesspm.lock.json')).packages['@acme/lint'].approved, '1.0.0');
  assert.deepEqual(hooks(dir), [KIT_HOOK, LINT_HOOK]);
  assert.equal(run(dir, 'sync', '--check').status, 0);

  assert.match(run(dir, 'approve', '@acme/kit').stdout, /^@acme\/kit is already trusted in harnesspm\.json\.\n/);
  assert.match(run(dir, 'approve', '@acme/kit', '--pin').stdout, /^@acme\/kit is already trusted with true in harnesspm\.json\. To pin it, change its entry to "pin"\.\n/);
  assert.deepEqual(config(dir)['trust'], { '@acme/kit': true, '@acme/lint': 'pin' });
});

test('approve <package> names only a harness package that the project installs', () => {
  const dir = app();
  const unknown = run(dir, 'approve', '@acme/nope');
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /@acme\/nope is not a harness package that this project installs\. `npx -y @harnesspm\/cli help` lists them\./);
  assert.match(run(dir, 'approve', '--pin').stderr, /Usage: harnesspm approve \[<package> \[--pin\]\]/);
  assert.match(run(dir, 'approve', '@acme/kit', '@acme/lint').stderr, /Usage: harnesspm approve \[<package> \[--pin\]\]/);
  assert.equal(config(dir)['trust'], undefined);
});

test('approve at a person\'s terminal asks about each package and writes the answers', { skip: !hasTerminal && 'needs `script` from util-linux' }, () => {
  const dir = app();
  const result = runInTerminal(dir, {}, 'p\ny\n', 'approve');
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /⏳ 2 packages have tools that stay off until you trust them\.\n/);
  assert.match(result.stdout, /@acme\/kit 1\.0\.0: 1 script, 1 hook\n  kit:fmt — Format with kit · a PostToolUse hook runs it\n/);
  assert.match(result.stdout, /Trust @acme\/kit\? \[y\/p\/N\] /);
  assert.match(result.stdout, /✅ trusted @acme\/kit in harnesspm\.json \("pin": this version only\)\n✅ trusted @acme\/lint in harnesspm\.json\n/);
  assert.deepEqual(config(dir)['trust'], { '@acme/kit': 'pin', '@acme/lint': true });
  assert.deepEqual(hooks(dir), [KIT_HOOK, LINT_HOOK]);
});

test('approve at a terminal: Enter skips, and nothing is written', { skip: !hasTerminal && 'needs `script` from util-linux' }, () => {
  const dir = app();
  const before = read(dir, 'harnesspm.json');
  const result = runInTerminal(dir, {}, '\nn\n', 'approve');
  assert.equal(result.status, 0, result.stdout);
  assert.match(result.stdout, /Trust @acme\/lint\? \[y\/p\/N\] /);
  assert.doesNotMatch(result.stdout, /✅ trusted/);
  assert.equal(read(dir, 'harnesspm.json'), before);
});

test('approve in a terminal that an agent, CI or a cloud session runs asks nothing and ends at once', { skip: !hasTerminal && 'needs `script` from util-linux' }, () => {
  const dir = app();
  const before = read(dir, 'harnesspm.json');
  // Nobody types, and stdin stays open: a question would wait until the test's own timeout.
  for (const env of [{ CI: 'true' }, { CLAUDE_CODE_REMOTE: 'true' }] as Record<string, string>[]) {
    const started = Date.now();
    const result = runInTerminal(dir, env, undefined, 'approve');
    assert.equal(result.status, 0, result.stdout);
    assert.ok(Date.now() - started < 20_000, JSON.stringify(env));
    assert.doesNotMatch(result.stdout, /Trust @acme/);
  }
  for (const env of [{ AI_AGENT: 'claude-code_2_agent' }, { GEMINI_CLI: '1' }] as Record<string, string>[]) {
    const result = runInTerminal(dir, env, undefined, 'approve');
    assert.equal(result.status, 1, JSON.stringify(env));
    assert.match(result.stdout, /is for a person/);
  }
  assert.equal(read(dir, 'harnesspm.json'), before);
});
