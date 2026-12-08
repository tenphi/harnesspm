// The site shows real output of the example app that docs-site/examples/acme.mjs writes. This test writes the app, runs
// the commands the site shows, and fails when the output and the site drift apart. Fix the site with the new output.
import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { runWith } from './helpers.ts';

const REPO = path.join(import.meta.dirname, '..');
const VERSION = (JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')) as { version: string }).version;
const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A documented output as a pattern: `…` cuts any text, in a line or across lines, and `{version}` is this version. */
function pattern(doc: string, whole = true): RegExp {
  const body = doc.trimEnd().split('…').map(escape).join('[^]*?').replaceAll(escape('{version}'), escape(VERSION));
  return new RegExp(whole ? `^${body}\\n$` : body);
}

/** The output that a Markdown page shows under `$ <command>`, in a `text` code block. */
function shown(file: string, command: string): string {
  const text = fs.readFileSync(path.join(REPO, file), 'utf8');
  const head = `\`\`\`text\n$ ${command}\n`;
  const start = text.indexOf(head);
  assert.ok(start >= 0, `${file} shows \`${command}\``);
  const rest = text.slice(start + head.length);
  return rest.slice(0, rest.indexOf('```'));
}

/** The first code block in `language` on a Markdown page. */
function block(file: string, language: string): string {
  const [, body] = new RegExp(`\`\`\`${language}\\n([^]*?)\`\`\``).exec(fs.readFileSync(path.join(REPO, file), 'utf8')) ?? [];
  assert.ok(body !== undefined, `${file} has a ${language} block`);
  return body;
}

function git(cwd: string, ...args: string[]): SpawnSyncReturns<string> {
  return spawnSync('git', args, { cwd, encoding: 'utf8' });
}

test('the site shows what the CLI prints in the example app: the start, init, the report and an upgrade', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harnesspm-examples-'));
  const acme = path.join(REPO, 'docs-site/examples/acme.mjs');
  const made = spawnSync(process.execPath, [acme, root], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  const app = path.join(root, 'app');
  // The example's stand-in npm installs harnesspm from this repository.
  const env = { PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env['PATH'] ?? ''}` };

  const start = runWith(app, env);
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, pattern(fs.readFileSync(path.join(REPO, 'docs-site/examples/start.txt'), 'utf8')), 'docs-site/examples/start.txt');

  const init = runWith(app, env, 'init');
  assert.equal(init.status, 0, init.stderr);
  assert.match(init.stdout, pattern(shown('docs/guide/setup.md', 'npx -y @harnesspm/cli init')), 'docs/guide/setup.md, init');

  const report = runWith(app, env);
  assert.equal(report.status, 0, report.stderr);
  assert.match(report.stdout, pattern(shown('docs/guide/setup.md', 'npx -y @harnesspm/cli')), 'docs/guide/setup.md, the report');

  // The upgrade in the Use guide: the app trusts @acme/ui, as in the setup guide, and a branch installs 4.3.0.
  const config = path.join(app, 'harnesspm.json');
  fs.writeFileSync(config, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(config, 'utf8')), trust: { '@acme/ui': true } }, null, 2)}\n`);
  assert.equal(runWith(app, env, 'sync').status, 0);
  const upgraded = spawnSync(process.execPath, [acme, root, '--upgrade'], { encoding: 'utf8', env: { ...process.env, HOME: path.join(root, 'home') } });
  assert.equal(upgraded.status, 0, upgraded.stderr);
  assert.equal(runWith(app, env, 'sync').status, 0);
  assert.equal(git(app, 'diff', '--quiet', 'main', '--', 'AGENTS.md', 'CLAUDE.md').status, 0, 'the block names no versions, so a changed script leaves it');
  assert.match(git(app, 'diff', '--no-color', 'main', '--', 'harnesspm.lock.json').stdout, pattern(block('docs/guide/use.md', 'diff'), false), 'docs/guide/use.md, the lock');

  const diff = runWith(app, env, 'diff');
  assert.equal(diff.status, 0, diff.stderr);
  assert.equal(diff.stderr, '', 'the old version downloads from the stand-in registry with the integrity in the old lock');
  assert.match(diff.stdout, pattern(shown('docs/guide/use.md', 'npx -y @harnesspm/cli diff')), 'docs/guide/use.md, diff');
});
