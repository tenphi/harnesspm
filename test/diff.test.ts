import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { homeOf, PLUGIN_SCHEMA, project, read, run, writeFiles } from './helpers.ts';

function npm(cwd: string, home: string, ...args: string[]): string {
  const result = spawnSync('npm', [...args, '--no-audit', '--no-fund', '--silent'], { cwd, encoding: 'utf8', env: { ...process.env, HOME: home, npm_config_cache: path.join(home, '.npm') } });
  assert.equal(result.status, 0, `npm ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

/** Packs one version of a package with a rule, a script and docs into `work`, and returns the tarball. */
function pack(work: string, home: string, version: string, files: Record<string, string>): string {
  const dir = path.join(work, `styles-${version}`);
  writeFiles(dir, {
    'package.json': JSON.stringify({ name: '@acme/styles', version, files: ['harness', 'docs'] }),
    'harness/plugin.json': JSON.stringify({ $schema: PLUGIN_SCHEMA, name: 'acme-styles', extensions: { 'dev.harnesspm': { docs: '../docs', scripts: { check: { file: 'check.mjs', description: 'Check styles' } } } } }),
    'docs/intro.md': '# Intro\n\nText.\n',
    ...files,
  });
  return path.join(work, npm(dir, home, 'pack', '--pack-destination', work));
}

test('S5: diff lists what changed since the merge base and shows the text of each unit a new version changed', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'harnesspm-diff-'));
  const home = path.join(work, 'home');
  const v1 = pack(work, home, '1.0.0', {
    'harness/dev.harnesspm/rules/usage.md': '# Styles\n\nUse tokens.\n',
    'harness/check.mjs': 'console.log("ok");\n',
  });
  const v2 = pack(work, home, '1.1.0', {
    'harness/dev.harnesspm/rules/usage.md': '# Styles\n\nUse tokens and states.\n',
    'harness/check.mjs': 'console.log("checked");\n',
    'harness/skills/theme/SKILL.md': '---\nname: theme\ndescription: Make a theme\n---\n\n# Theme\n',
  });

  const dir = project({ '@acme/styles': `file:${v1}` });
  writeFiles(dir, {
    'harnesspm.json': JSON.stringify({ trust: { '@acme/styles': true } }),
    'harness/plugin.json': JSON.stringify({ $schema: PLUGIN_SCHEMA, name: 'app' }),
    'harness/dev.harnesspm/rules/review.md': '# Review\n\nAsk first.\n',
    '.gitignore': 'node_modules/\n.harnesspm/\n',
  });
  npm(dir, homeOf(dir), 'install', '--ignore-scripts');
  assert.equal(run(dir, 'sync').status, 0);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'one');
  const reviewed = git(dir, 'rev-parse', 'HEAD');

  // No origin/HEAD: diff says how to name a ref.
  const unset = run(dir, 'diff');
  assert.equal(unset.status, 1);
  assert.match(unset.stderr, /origin\/HEAD is not set\. Name a ref, such as `npx -y @harnesspm\/cli diff main`/);
  // Where HEAD meets origin/HEAD, as for the reviewed state.
  git(dir, 'update-ref', 'refs/remotes/origin/main', reviewed);
  git(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  assert.match(run(dir, 'diff').stdout, /^harnesspm diff: merge base with origin\/main \([0-9a-f]{7}\) → this folder: no harness changes\.$/m);

  npm(dir, homeOf(dir), 'install', '--ignore-scripts', `@acme/styles@file:${v2}`);
  const stale = run(dir, 'diff');
  assert.match(stale.stderr, /harnesspm\.lock\.json does not match the installed packages/, 'an old lock is compared as it is, and diff says so');
  assert.equal(run(dir, 'sync').status, 0);
  writeFiles(dir, { 'harness/dev.harnesspm/rules/review.md': '# Review\n\nAsk first, then act.\n' });
  assert.equal(run(dir, 'sync').status, 0);

  const result = run(dir, 'diff');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '', 'the old version downloads with the integrity in the old lock');
  const text = result.stdout;
  assert.match(text, /📦 Packages\n {2}~ @acme\/styles 1\.0\.0 → 1\.1\.0\n/);
  assert.match(text, /^ {2}~ acme-styles:rules\/usage \(@acme\/styles 1\.0\.0 → 1\.1\.0\)$/m);
  assert.match(text, /^ {2}~ acme-styles:scripts\/check \(@acme\/styles 1\.0\.0 → 1\.1\.0\)$/m);
  assert.match(text, /^ {2}\+ acme-styles:skills\/theme \(@acme\/styles 1\.0\.0 → 1\.1\.0\)$/m);
  assert.doesNotMatch(text, /acme-styles:docs/, 'unchanged units are left out');
  assert.match(text, /^ {2}~ app:rules\/review \(this project\)$/m);
  assert.match(text, /📝 This project's own units: `git diff [0-9a-f]{7} -- harness harnesspm\.json`/);
  assert.match(text, /🔐 Trust\n {2}@acme\/styles is trusted, so the changed acme-styles:scripts\/check runs without a person's approval/);
  assert.match(text, /📄 @acme\/styles 1\.0\.0 → 1\.1\.0/);
  assert.match(text, /--- @acme\/styles@1\.0\.0\/harness\/dev\.harnesspm\/rules\/usage\.md\n\+\+\+ @acme\/styles@1\.1\.0\/harness\/dev\.harnesspm\/rules\/usage\.md\n@@ .* @@\n # Styles\n \n-Use tokens\.\n\+Use tokens and states\.\n/);
  assert.match(text, /-console\.log\("ok"\);\n\+console\.log\("checked"\);/);
  assert.match(text, /\+\+\+ @acme\/styles@1\.1\.0\/harness\/skills\/theme\/SKILL\.md\n/);
  assert.doesNotMatch(text, /Review|Ask first/, "the project's own text stays in git's diff");

  // A ref names the commit to compare with.
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'two');
  assert.match(run(dir, 'diff', 'HEAD').stdout, /^harnesspm diff: HEAD \([0-9a-f]{7}\) → this folder: no harness changes\.$/m);
  assert.match(run(dir, 'diff', reviewed).stdout, /~ @acme\/styles 1\.0\.0 → 1\.1\.0/);
  const wrong = run(dir, 'diff', 'no-such-branch');
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /no-such-branch is not a commit here/);
  assert.ok(!fs.readdirSync(dir).some((name) => name.startsWith('harnesspm-diff')), 'diff leaves no files behind');
  assert.equal(read(dir, 'harnesspm.json'), JSON.stringify({ trust: { '@acme/styles': true } }));

  // A lock without integrity, as harnesspm 0.3 wrote with pnpm: the old version is checked against the package manager's
  // lockfile at that commit, not the one here, which lists only the new version.
  const old = path.join(work, 'old');
  git(dir, 'worktree', 'add', '-q', '--detach', old, reviewed);
  const lock = JSON.parse(read(old, 'harnesspm.lock.json')) as { packages: Record<string, { integrity?: string }> };
  delete lock.packages['@acme/styles']!.integrity;
  const packageLock = JSON.parse(read(old, 'package-lock.json')) as { packages: Record<string, { integrity?: string }> };
  packageLock.packages['node_modules/@acme/styles']!.integrity = `sha512-${Buffer.alloc(64).toString('base64')}`;
  writeFiles(old, { 'harnesspm.lock.json': JSON.stringify(lock, null, 2), 'package-lock.json': JSON.stringify(packageLock, null, 2) });
  git(old, 'commit', '-q', '-am', 'a lock without integrity, and a wrong one in package-lock.json');
  const mismatch = run(dir, 'diff', git(old, 'rev-parse', 'HEAD'));
  assert.match(mismatch.stderr, /@acme\/styles 1\.0\.0: @acme\/styles: the downloaded tarball does not match the integrity in the lock\. Its text is not shown\./);
  delete packageLock.packages['node_modules/@acme/styles']!.integrity;
  writeFiles(old, { 'package-lock.json': JSON.stringify(packageLock, null, 2) });
  git(old, 'commit', '-q', '-am', 'no integrity anywhere');
  const unchecked = run(dir, 'diff', git(old, 'rev-parse', 'HEAD'));
  assert.match(unchecked.stderr, /@acme\/styles 1\.0\.0: no integrity in harnesspm\.lock\.json or the package manager's lockfile at [0-9a-f]{7}, so the download is not checked/);
  assert.match(unchecked.stdout, /-Use tokens\.\n\+Use tokens and states\./, 'the text still shows');
});
