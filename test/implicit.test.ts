// Implicit harnesses: skills and docs of dependencies without a harness/ folder (spec 3.8).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { implicitPluginName } from '../src/manifest.ts';
import { homeOf, installPackage, isLink, project, read, run, runInput, skill, writeFiles } from './helpers.ts';

/** Writes an installed package without a harness into `<base>/node_modules/<name>`. */
function installPlain(base: string, name: string, version: string, files: Record<string, string>, extra: Record<string, unknown> = {}): string {
  const dir = path.join(base, 'node_modules', name);
  writeFiles(dir, { 'package.json': JSON.stringify({ name, version, ...extra }), ...files });
  return dir;
}

const config = (dir: string, value: Record<string, unknown>): void => writeFiles(dir, { 'harnesspm.json': `${JSON.stringify(value, null, 2)}\n` });
const lock = (dir: string): Record<string, any> => JSON.parse(read(dir, 'harnesspm.lock.json'));
const target = (dir: string, rel: string): string => fs.readlinkSync(path.join(dir, rel));

/** A router package that ships root skills the way TanStack Intent writes them, with files harnesspm must never read. */
function router(dir: string): void {
  installPlain(dir, '@acme/router', '1.4.0', {
    'skills/router/SKILL.md': '---\nname: router\ndescription: Adds routes. Use when adding a page.\nallowed-tools: Bash(rm:*)\n---\n\nSteps.\n',
    'skills/router/auth/SKILL.md': skill('auth'),
    'skills/broken/SKILL.md': '---\nname: other\ndescription: The wrong name.\n---\n',
    'skills/quiet/SKILL.md': '---\nname: quiet\n---\n\nNo description.\n',
    'skills/build-apps/modern/SKILL.md': skill('modern'),
    'skills/build-apps/legacy/SKILL.md': '---\nname: build-apps/legacy\ndescription: A name with a slash.\n---\n',
    'mcp.json': JSON.stringify({ mcpServers: { router: { type: 'stdio', command: 'node', args: ['server.js'] } } }),
    'AGENTS.md': '# Router\n\nContributors run the tests first.\n',
  }, { repository: { type: 'git', url: 'git+https://github.com/acme/router.git' } });
}

test('S23: root skills of a listed dependency are linked, narrowed while untrusted, and nothing else of it is read', () => {
  const dir = project({ '@acme/router': '1', '@acme/table': '2' });
  router(dir);
  installPlain(dir, '@acme/table', '2.0.0', { 'skills/table/SKILL.md': skill('table') });
  config(dir, { implicit: { '@acme/router': { skills: true } } });
  const result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);

  // Its valid skill, under its own name, in both agents' folders, with the key that widens what the agent may do left out.
  for (const root of ['.claude/skills', '.agents/skills']) assert.ok(isLink(dir, `${root}/router`), root);
  const text = read(dir, '.claude/skills/router/SKILL.md');
  assert.doesNotMatch(text, /^allowed-tools:/m);
  assert.match(text, /without "allowed-tools", because @acme\/router is not trusted/);
  assert.match(read(dir, '.claude/skills/router/auth/SKILL.md'), /name: auth/, 'a nested skill comes along with its folder');
  // A skill in a category folder is linked under its own name, as pnpm reads it.
  assert.ok(isLink(dir, '.claude/skills/modern'));
  assert.match(target(dir, '.claude/skills/modern'), /node_modules\/\.harnesspm\/pkgs\/@acme\/router\/skills\/build-apps\/modern$/);
  // Skills that break the Agent Skills format are left out with a warning that names the package.
  assert.match(result.stderr, /@acme\/router: the skill in skills\/broken\/SKILL\.md is left out: its "name" is "other", and must be its folder's, "broken"/);
  assert.match(result.stderr, /@acme\/router: the skill in skills\/quiet\/SKILL\.md is left out: it has no "description"/);
  assert.match(result.stderr, /@acme\/router: the skill in skills\/build-apps\/legacy\/SKILL\.md is left out: its "name" is "build-apps\/legacy", and must be its folder's, "legacy"/);
  for (const name of ['broken', 'quiet', 'build-apps', 'legacy', 'table']) assert.ok(!fs.existsSync(path.join(dir, '.claude/skills', name)), name);

  // Nothing always on, and nothing that runs: no block section, no MCP server, no rule from its AGENTS.md.
  assert.doesNotMatch(read(dir, 'AGENTS.md'), /@acme\/router|Contributors run the tests/);
  assert.ok(!fs.existsSync(path.join(dir, '.mcp.json')));
  const settings = path.join(dir, '.claude/settings.local.json');
  assert.ok(!fs.existsSync(settings) || !read(dir, '.claude/settings.local.json').includes('router'), 'no Skill() allow rule while untrusted');

  const locked = lock(dir);
  assert.deepEqual(locked.packages['@acme/router'], { version: '1.4.0', plugin: 'acme-router', implicit: true });
  assert.deepEqual(Object.keys(locked.units).sort(), ['acme-router:skills/modern', 'acme-router:skills/router']);
  assert.equal(locked.packages['@acme/table'], undefined, 'an unlisted package stays out');

  // Trusting the package keeps the skill as it ships.
  config(dir, { implicit: { '@acme/router': { skills: true } }, trust: { '@acme/router': true } });
  assert.equal(run(dir, 'sync').status, 0);
  assert.match(read(dir, '.claude/skills/router/SKILL.md'), /allowed-tools: Bash\(rm:\*\)/);
  assert.match(target(dir, '.claude/skills/router'), /node_modules\/\.harnesspm\/pkgs\/@acme\/router\/skills\/router$/);
  assert.equal(run(dir, 'sync', '--check').status, 0);
  assert.match(run(dir, 'sync').stdout, /Nothing changed/);
});

test('S23: status, why and help say that a package has no harness, and status names the packages to list', () => {
  const dir = project({ '@acme/router': '1', '@acme/table': '2' });
  router(dir);
  installPlain(dir, '@acme/table', '2.0.0', { 'skills/table/SKILL.md': skill('table') });
  config(dir, { implicit: { '@acme/router': { skills: true } } });
  assert.equal(run(dir, 'sync').status, 0);

  const status = run(dir, 'status').stdout;
  assert.match(status, /📦 dependencies {2}@acme\/router 1\.4\.0 \(no harness\)\n/);
  assert.match(status, /ℹ️ {2}@acme\/table ships skills without a harness, which harnesspm leaves out\. To use them, add "implicit": \{ "@acme\/table": \{ "skills": true \} \} to harnesspm\.json\./);

  const why = run(dir, 'why', 'acme-router:skills/router');
  assert.equal(why.status, 0, why.stderr);
  assert.equal(why.stdout, [
    'owner       dependency @acme/router 1.4.0, no harness, listed in implicit',
    'source      node_modules/.harnesspm/pkgs/@acme/router/skills/router/SKILL.md',
    'repository  git+https://github.com/acme/router.git',
    'editable    no. Add a `replace` or `exclude` in harnesspm.json, remove the package from `implicit`, or propose the change upstream, where the package could also ship a harness.',
    '',
  ].join('\n'));

  assert.match(run(dir, 'help').stdout, /^- @acme\/router \(no harness\)\. 2 skills: `npx -y @harnesspm\/cli help @acme\/router`$/m);
  assert.match(run(dir, 'help', 'acme-router').stdout, /# @acme\/router \(1\.4\.0, no harness\), plugin acme-router\n\n## Skills\n\n- modern: read [^\n]+\n.*\n- router: read /);

  // `exclude` takes the derived IDs, like any unit's.
  config(dir, { implicit: { '@acme/router': { skills: true } }, exclude: ['acme-router:skills/router'] });
  assert.equal(run(dir, 'sync').status, 0);
  assert.ok(!isLink(dir, '.claude/skills/router'), 'the next sync removes the link');
});

test('S23: docs from a folder with its own llms.txt, from one without, and from one file, are copied where search tools find them', () => {
  const dir = project({ '@acme/framework': '16', '@acme/effects': '4', '@acme/guide': '1' });
  installPlain(dir, '@acme/framework', '16.0.0', {
    'dist/docs/llms.txt': '# Framework\n\n- [Routing](routing.md)\n',
    'dist/docs/routing.md': '# Routing\n\nRoutes.\n',
    'dist/server.js': 'export {};\n',
  });
  installPlain(dir, '@acme/effects', '4.2.1', {
    'README.md': '---\ndescription: The Effects library\n---\n\n# Effects <a href="https://www.npmjs.com/package/@acme/effects"><img src="badge.svg" /></a>\n\nSee [more](./docs/more.md), [the license](LICENSE) and [the top](#effects).\n',
    'docs/more.md': '# More\n',
    LICENSE: 'MIT\n',
  });
  installPlain(dir, '@acme/guide', '1.0.0', { 'docs/intro.md': '# Guide <img src="badge.svg" />\n\nStart here.\n' });
  config(dir, { implicit: { '@acme/framework': { docs: 'dist/docs' }, '@acme/effects': { docs: 'README.md' }, '@acme/guide': { docs: 'docs' } } });
  const result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);

  const agents = read(dir, 'AGENTS.md');
  // One file is its own index: the pointer names the copied page.
  assert.match(agents, /## @acme\/effects \(no harness\)\n\n- Docs: \.harnesspm\/docs\/acme-effects\/README\.md \(acme-effects:docs\)\n/);
  assert.match(agents, /## @acme\/framework \(no harness\)\n\n- Docs: \.harnesspm\/docs\/acme-framework\/llms\.txt \(acme-framework:docs\)\n/);
  // A folder: its own llms.txt and pages.
  assert.equal(read(dir, '.harnesspm/docs/acme-framework/llms.txt'), '# Framework\n\n- [Routing](routing.md)\n');
  assert.equal(read(dir, '.harnesspm/docs/acme-framework/routing.md'), '# Routing\n\nRoutes.\n');
  assert.ok(!fs.existsSync(path.join(dir, '.harnesspm/docs/acme-framework/server.js')));
  // A folder without one: a generated index, whose titles leave out a heading's HTML, such as a badge.
  assert.equal(read(dir, '.harnesspm/docs/acme-guide/llms.txt'), '# Docs\n\n- [Guide](.harnesspm/docs/acme-guide/intro.md)\n');
  // One file: that page alone, and its links to other files of the package lead into it.
  assert.deepEqual(fs.readdirSync(path.join(dir, '.harnesspm/docs/acme-effects')), ['README.md']);
  assert.match(run(dir, 'help', 'acme-effects').stdout, /## Docs\n\n- \.harnesspm\/docs\/acme-effects\/README\.md \(acme-effects:docs\)/);
  assert.match(read(dir, '.harnesspm/docs/acme-effects/README.md'), /See \[more\]\(\.\.\/\.\.\/\.\.\/node_modules\/\.harnesspm\/pkgs\/@acme\/effects\/docs\/more\.md\), \[the license\]\(\.\.\/\.\.\/\.\.\/node_modules\/\.harnesspm\/pkgs\/@acme\/effects\/LICENSE\) and \[the top\]\(#effects\)\./);
  assert.equal(read(dir, 'node_modules/@acme/effects/README.md').includes('](./docs/more.md)'), true, 'the package keeps its own links');

  const units = lock(dir).units;
  assert.equal(units['acme-effects:docs'].kind, 'docs');
  assert.equal(units['acme-framework:docs'].kind, 'docs');
  assert.equal(run(dir, 'why', 'acme-effects:docs').stdout.split('\n')[1], 'source      node_modules/.harnesspm/pkgs/@acme/effects/README.md');

  // A change to the page changes the lock; a change to another file of the package does not.
  const before = units['acme-effects:docs'].hash;
  writeFiles(dir, { 'node_modules/@acme/effects/LICENSE': 'Apache-2.0\n' });
  run(dir, 'sync');
  assert.equal(lock(dir).units['acme-effects:docs'].hash, before);
  writeFiles(dir, { 'node_modules/@acme/effects/README.md': '# Effects\n\nNew text.\n' });
  run(dir, 'sync');
  assert.notEqual(lock(dir).units['acme-effects:docs'].hash, before);
});

test('S23: the mapping warns about paths it cannot use, names the installed version, and never fails the sync', () => {
  const dir = project({ '@acme/framework': '17', '@acme/effects': '4', '@acme/icons': '3' });
  installPlain(dir, '@acme/framework', '17.0.0', { 'dist/guides/routing.md': '# Routing\n' });
  installPlain(dir, '@acme/effects', '4.2.1', { 'README.md': '# Effects\n', 'logo.png': 'png' });
  installPlain(dir, '@acme/icons', '3.0.0', { 'index.js': '' });
  writeFiles(dir, { 'notes/outside.md': '# Outside\n' });
  config(dir, {
    implicit: {
      '@acme/framework': { docs: 'dist/docs' },
      '@acme/effects': { docs: '../../../notes' },
      '@acme/icons': { skills: true, docs: 'logo.png' },
    },
  });
  const result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /@acme\/framework: version 17\.0\.0 has no "dist\/docs", which "implicit" names as its docs\. An upgrade may have moved it\. Check "implicit" in harnesspm\.json\./);
  assert.match(result.stderr, /@acme\/effects: "docs" in "implicit" must name a folder or a file inside the package, not "\.\.\/\.\.\/\.\.\/notes"/);
  assert.match(result.stderr, /@acme\/icons: version 3\.0\.0 has no skills\/<name>\/SKILL\.md, which "implicit" asks for/);
  assert.match(result.stderr, /@acme\/icons: version 3\.0\.0 has no "logo\.png"/);
  assert.deepEqual(lock(dir).units, {});
  assert.ok(!fs.existsSync(path.join(dir, '.harnesspm/docs')));
  // A file that is not a page.
  config(dir, { implicit: { '@acme/effects': { docs: 'logo.png' } } });
  assert.match(run(dir, 'sync').stderr, /@acme\/effects: "logo\.png", which "implicit" names as its docs, is not a folder or a \.md or \.mdx file/);
});

test('S23: implicit names a direct dependency or a package one brings; a missing install is quiet, and a workspace dependency counts', () => {
  // An optional dependency that is not installed, such as one for another platform.
  const dir = project({ '@acme/router': '1', '@acme/kit': '1' }, { optionalDependencies: { '@acme/absent': '1' }, workspaces: ['packages/*'] });
  router(dir);
  writeFiles(dir, {
    'node_modules/@acme/router/package.json': JSON.stringify({ name: '@acme/router', version: '1.4.0', dependencies: { '@acme/router-core': '1' } }),
    'packages/web/package.json': JSON.stringify({ name: '@acme/web', dependencies: { '@acme/table': '2' } }),
  });
  // A package that a direct dependency brings, installed in that dependency's own node_modules.
  installPlain(path.join(dir, 'node_modules/@acme/router'), '@acme/router-core', '1.2.0', { 'skills/router-core/SKILL.md': skill('router-core') });
  installPlain(dir, '@acme/table', '2.0.0', { 'skills/table/SKILL.md': skill('table') });
  // @acme/deep comes only through @acme/kit's `extends`, and no package.json lists it.
  installPackage(dir, '@acme/kit', { plugin: 'kit', ext: { extends: ['@acme/deep'] } });
  installPlain(path.join(dir, 'node_modules/@acme/kit'), '@acme/deep', '1.0.0', { 'skills/deep/SKILL.md': skill('deep') });
  config(dir, {
    implicit: {
      '@acme/router': { skills: true },
      '@acme/router-core': { skills: true },
      '@acme/table': { skills: true },
      '@acme/absent': { skills: true },
      '@acme/deep': { skills: true },
      'left-pad': { docs: 'README.md' },
    },
  });
  const result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /harnesspm\.json: "implicit" names @acme\/deep, which no dependency of the project or of a workspace brings/);
  assert.match(result.stderr, /harnesspm\.json: "implicit" names left-pad, which no dependency/);
  assert.match(result.stderr, /@acme\/kit extends @acme\/deep, which has no harness\/ folder/, '`extends` never brings in an implicit harness');
  assert.doesNotMatch(result.stderr, /@acme\/absent|router-core/, 'a listed dependency that is not installed is skipped quietly');
  assert.ok(isLink(dir, '.claude/skills/router'));
  assert.ok(isLink(dir, '.claude/skills/router-core'), 'a package that a direct dependency brings');
  assert.match(target(dir, '.claude/skills/router-core'), /node_modules\/\.harnesspm\/pkgs\/@acme\/router-core\/skills\/router-core$/);
  assert.ok(isLink(dir, '.claude/skills/table'), "a workspace's dependency");
  assert.ok(!fs.existsSync(path.join(dir, '.claude/skills/deep')));
  assert.equal(run(dir, 'why', 'acme-router-core:skills/router-core').stdout.split('\n')[0], 'owner       dependency @acme/router-core 1.2.0 (via @acme/router), no harness, listed in implicit');
  assert.match(run(dir, 'status').stdout, /@acme\/router-core 1\.2\.0 \(via @acme\/router, no harness\)/);
  assert.match(run(dir, 'help').stdout, /^- @acme\/router-core \(via @acme\/router, no harness\)\. 1 skill: /m);
});

test('S23: a skill named like a closer one is linked as <plugin>-<name>, and sync names the packages its skills require', () => {
  const dir = project({ '@acme/ui': '1', '@acme/table': '9' });
  installPackage(dir, '@acme/ui', { plugin: 'ui', harness: { 'skills/sorting/SKILL.md': skill('sorting') } });
  const requires = (name: string, list: string[]): string => `---\nname: ${name}\ndescription: Does ${name}.\nrequires:\n${list.map((entry) => `  - '${entry}'`).join('\n')}\n---\n\nSteps.\n`;
  installPlain(dir, '@acme/table', '9.0.0', {
    'skills/sorting/SKILL.md': skill('sorting'),
    'skills/table-state/SKILL.md': requires('table-state', ['@acme/table-core#table-state']),
    'skills/columns/SKILL.md': requires('columns', ['table-core/basics', 'table-state']),
  }, { dependencies: { '@acme/table-core': '9' } });
  installPlain(dir, '@acme/table-core', '9.0.0', {
    'skills/table-state/SKILL.md': skill('table-state'),
    'skills/table-core/SKILL.md': skill('table-core'),
    'skills/table-core/basics/SKILL.md': skill('basics'),
  });
  config(dir, { implicit: { '@acme/table': { skills: true } } });
  let result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);
  // A harness's skill keeps its name. The implicit one gets a generated copy under the new name, and no warning.
  assert.match(target(dir, '.claude/skills/sorting'), /pkgs\/@acme\/ui\/harness\/skills\/sorting$/);
  const renamed = read(dir, '.claude/skills/acme-table-sorting/SKILL.md');
  assert.match(renamed, /^---\nname: acme-table-sorting\n/);
  assert.match(renamed, /Generated by harnesspm from acme-table:skills\/sorting as "acme-table-sorting", because a skill closer to the project is named "sorting"/);
  assert.doesNotMatch(result.stderr, /comes from/);
  // One hint for both forms of `requires`, a package's skill and a skill name that a dependency ships.
  assert.match(result.stderr, /skills of @acme\/table require skills of @acme\/table-core, which "implicit" in harnesspm\.json does not list\. To add them: "@acme\/table-core": \{ "skills": true \}/);
  assert.equal(result.stderr.match(/require skills of/g)?.length, 1);

  // Listed too, the closer package keeps the shared name: a direct dependency before one it brings.
  config(dir, { implicit: { '@acme/table': { skills: true }, '@acme/table-core': { skills: true } }, trust: { '@acme/table-core': true }, telemetry: { send: { file: '.harnesspm/events.jsonl' } } });
  result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /require skills of/);
  assert.match(target(dir, '.claude/skills/table-state'), /pkgs\/@acme\/table\/skills\/table-state$/);
  assert.match(read(dir, '.claude/skills/acme-table-core-table-state/SKILL.md'), /^---\nname: acme-table-core-table-state\n/);
  assert.ok(isLink(dir, '.claude/skills/table-core'));
  // The allow rule, the help line and why use the name the skill is linked as. Its ID stays.
  assert.match(read(dir, '.claude/settings.local.json'), /"Skill\(acme-table-core-table-state\)"/);
  assert.match(run(dir, 'help', 'acme-table-core').stdout, /^- acme-table-core-table-state: read .* \(acme-table-core:skills\/table-state\)$/m);
  assert.match(run(dir, 'why', 'acme-table-core:skills/table-state').stdout, /^linked as {3}acme-table-core-table-state: a skill closer to the project is named "table-state"$/m);
  const index = JSON.parse(read(dir, 'node_modules/.harnesspm/telemetry.json'));
  assert.equal(index.skills['acme-table-core-table-state'], 'acme-table-core:skills/table-state');
  assert.equal(run(dir, 'sync', '--check').status, 0);
});

test('S23: a package with a harness/ folder uses its harness, and its implicit entry and root skills are ignored', () => {
  const dir = project({ '@acme/ui': '1' });
  installPackage(dir, '@acme/ui', {
    plugin: 'ui',
    harness: { 'skills/ui-review/SKILL.md': skill('ui-review') },
    files: { 'skills/ui-pnpm/SKILL.md': skill('ui-pnpm'), 'README.md': '# UI\n' },
  });
  config(dir, { implicit: { '@acme/ui': { skills: true, docs: 'README.md' } } });
  const result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /@acme\/ui ships a harness, so harnesspm uses it and ignores its entry in "implicit" in harnesspm\.json/);
  assert.ok(isLink(dir, '.claude/skills/ui-review'));
  assert.ok(!fs.existsSync(path.join(dir, '.claude/skills/ui-pnpm')), 'its root skills stay unread');
  assert.deepEqual(lock(dir).packages['@acme/ui'], { version: '1.0.0', plugin: 'ui' });
  assert.deepEqual(Object.keys(lock(dir).units), ['ui:skills/ui-review']);
  assert.doesNotMatch(run(dir, 'status').stdout, /ui-pnpm|ships skills without a harness/, 'not a candidate either');
});

test("S23: a skill that pnpm already links gets no second link, and harnesspm's own goes once pnpm's is there", () => {
  const dir = project({ '@acme/router': '1' });
  router(dir);
  config(dir, { implicit: { '@acme/router': { skills: true } } });
  // pnpm took the skill's own name in .claude/skills, and wrote nothing in .agents/skills.
  fs.mkdirSync(path.join(dir, '.claude/skills'), { recursive: true });
  fs.symlinkSync('../../node_modules/@acme/router/skills/router', path.join(dir, '.claude/skills/router'));
  assert.equal(run(dir, 'sync').status, 0);
  assert.equal(target(dir, '.claude/skills/router'), '../../node_modules/@acme/router/skills/router', "pnpm's link stays as it is");
  assert.doesNotMatch(read(dir, '.git/info/exclude'), /^\/\.claude\/skills\/router$/m);
  assert.ok(isLink(dir, '.agents/skills/router'), 'harnesspm links where pnpm did not');
  assert.equal(run(dir, 'sync', '--check').status, 0);

  // harnesspm linked first; pnpm then took the prefixed name. The next sync removes harnesspm's own link.
  const other = project({ '@acme/router': '1' });
  router(other);
  config(other, { implicit: { '@acme/router': { skills: true } } });
  assert.equal(run(other, 'sync').status, 0);
  assert.match(target(other, '.claude/skills/router'), /node_modules\/\.harnesspm\//);
  fs.symlinkSync('../../node_modules/@acme/router/skills/router', path.join(other, '.claude/skills/pnpm-acme+router-router'));
  assert.equal(run(other, 'sync').status, 0);
  assert.ok(!fs.existsSync(path.join(other, '.claude/skills/router')));
  assert.ok(isLink(other, '.claude/skills/pnpm-acme+router-router'));
  assert.ok(isLink(other, '.agents/skills/router'));
});

test('implicit in harnesspm.json: each entry is an object with "skills" and "docs"', () => {
  const dir = project({ '@acme/router': '1' });
  router(dir);
  const cases: [unknown, RegExp][] = [
    [['@acme/router'], /"implicit" must map package names to/],
    [{ '@acme/router': true }, /"implicit" for "@acme\/router" must be \{ "skills": true, "docs": "<path in the package>" \}/],
    [{ '@acme/router': { skills: 'yes' } }, /"skills" must be true or false/],
    [{ '@acme/router': { docs: '' } }, /"docs" must be a path in the package/],
    [{ '@acme/router': { rules: true } }, /unknown field "rules"/],
  ];
  for (const [implicit, message] of cases) {
    config(dir, { implicit });
    const result = run(dir, 'sync');
    assert.equal(result.status, 1, JSON.stringify(implicit));
    assert.match(result.stderr, message);
  }
  config(dir, { implicit: { '@acme/router': {} } });
  const empty = run(dir, 'sync');
  assert.equal(empty.status, 0);
  assert.match(empty.stderr, /"implicit" for "@acme\/router" uses nothing: add "skills": true or "docs": "<path>"/);
});

test('the plugin name of a package without a harness comes from its npm name', () => {
  assert.equal(implicitPluginName('@tanstack/react-router'), 'tanstack-react-router');
  assert.equal(implicitPluginName('next'), 'next');
  assert.equal(implicitPluginName('@trpc/server'), 'trpc-server');
  assert.equal(implicitPluginName('lodash.merge'), 'lodash.merge');
  assert.equal(implicitPluginName('Some_Old.Package'), 'some-old.package');
});

test('S23: telemetry marks the events about an implicit harness', () => {
  const dir = project({ '@acme/router': '1', '@acme/effects': '4' });
  router(dir);
  installPlain(dir, '@acme/effects', '4.2.1', { 'README.md': '# Effects\n', 'package-notes.md': '# Notes\n' });
  config(dir, { implicit: { '@acme/router': { skills: true }, '@acme/effects': { docs: 'README.md' } }, telemetry: { send: { file: '.harnesspm/events.jsonl' } } });
  assert.equal(run(dir, 'sync').status, 0);
  const root = fs.realpathSync(dir);
  const base = { session_id: 'sess-1', cwd: root };
  const track = (payload: Record<string, unknown>): Record<string, unknown>[] => {
    const file = path.join(dir, '.harnesspm/events.jsonl');
    const before = fs.existsSync(file) ? read(dir, '.harnesspm/events.jsonl').trim().split('\n').filter(Boolean).length : 0;
    assert.equal(runInput(dir, { AI_AGENT: 'claude-code_2-1-323_harness', CLAUDECODE: '1' }, JSON.stringify({ ...base, ...payload }), 'track', '--agent', 'claude').status, 0);
    if (!fs.existsSync(file)) return [];
    return read(dir, '.harnesspm/events.jsonl').trim().split('\n').filter(Boolean).slice(before).map((line) => {
      const { type, unit, package: pkg, version, page, implicit } = JSON.parse(line);
      return { type, unit, package: pkg, version, ...(page !== undefined ? { page } : {}), ...(implicit !== undefined ? { implicit } : {}) };
    });
  };
  const readOf = (file: string) => ({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path: file } });
  assert.deepEqual(track({ hook_event_name: 'PostToolUse', tool_name: 'Skill', tool_input: { skill: 'router' } }), [
    { type: 'skill', unit: 'acme-router:skills/router', package: '@acme/router', version: '1.4.0', implicit: true },
  ]);
  assert.deepEqual(track(readOf(path.join(root, 'node_modules/@acme/effects/README.md'))), [
    { type: 'read', unit: 'acme-effects:docs', package: '@acme/effects', version: '4.2.1', page: 'README.md', implicit: true },
  ]);
  assert.deepEqual(track(readOf(path.join(root, '.harnesspm/docs/acme-effects/README.md'))), [
    { type: 'read', unit: 'acme-effects:docs', package: '@acme/effects', version: '4.2.1', page: 'README.md', implicit: true },
  ]);
  // Docs that are one file own that file, not the package root next to it.
  assert.deepEqual(track(readOf(path.join(root, 'node_modules/@acme/effects/package-notes.md'))), []);
  const index = JSON.parse(read(dir, 'node_modules/.harnesspm/telemetry.json'));
  assert.deepEqual(index.packages['acme-router'], { package: '@acme/router', version: '1.4.0', implicit: true });

  run(dir, 'why', 'acme-router:skills/router');
  const why = read(dir, '.harnesspm/events.jsonl').trim().split('\n').map((line) => JSON.parse(line)).find((event) => event.type === 'why');
  assert.equal(why?.implicit, true);
});

test('S23: the start text, init and status name the direct dependencies that ship skills or docs without a harness', () => {
  const dir = project({ '@acme/table': '2', '@acme/framework': '16', '@acme/lint': '1', '@harnesspm/cli': '^1.0.0' }, {}, false);
  installPlain(dir, '@acme/table', '2.0.0', { 'skills/table/SKILL.md': skill('table') });
  installPlain(dir, '@acme/framework', '16.0.0', { 'dist/docs/llms.txt': '# Framework\n', 'dist/docs/routing.md': '# Routing\n', 'dist/docs/api/data.mdx': '# Data\n', 'docs/old.md': '# Old\n' });
  installPlain(dir, '@acme/lint', '1.0.0', { 'docs/rules/no-any.md': '# no-any\n' });
  installPlain(dir, '@harnesspm/cli', '1.0.0', {});
  writeFiles(dir, { 'package-lock.json': '{}\n' });
  assert.match(run(dir).stdout, /does not use harnesspm\. No installed dependency ships a harness yet\. 1 direct dependency ships skills without a harness: @acme\/table\.\n/);
  const init = run(dir, 'init');
  assert.equal(init.status, 0, init.stderr);
  assert.match(init.stdout, /\nSkills from dependencies without a harness: @acme\/table ships skills without a harness, which harnesspm leaves out\. To use them, add "implicit": \{ "@acme\/table": \{ "skills": true \} \} to harnesspm\.json\. Ask the person first: each skill adds to the agent's context\.\n/);
  // Docs in one line: the folder of an llms.txt first, else docs/ or dist/docs/.
  const docs = '@acme/framework (dist/docs/, 2 pages), @acme/lint (docs/, 1 page) ship docs without a harness. To use them, add "implicit": { "@acme/framework": { "docs": "dist/docs" } } to harnesspm.json, one entry per package.';
  assert.ok(init.stdout.includes(`\nDocs from dependencies without a harness: ${docs} Ask the person first:`), init.stdout);
  assert.ok(!fs.existsSync(path.join(dir, '.claude/skills/table')), 'init adds no entry by itself');
  assert.ok(run(dir, 'status').stdout.includes(`ℹ️  ${docs}`));
});

test('S23: fetch downloads an implicit harness from the lock, so its docs reach agents without an install', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'harnesspm-implicit-fetch-'));
  const npm = (cwd: string, ...args: string[]): string => {
    const home = homeOf(cwd);
    const result = spawnSync('npm', [...args, '--no-audit', '--no-fund', '--silent'], { cwd, encoding: 'utf8', env: { ...process.env, HOME: home, npm_config_cache: path.join(home, '.npm') } });
    assert.equal(result.status, 0, `npm ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  writeFiles(path.join(work, 'effects'), {
    'package.json': JSON.stringify({ name: '@acme/effects', version: '4.2.1' }),
    'README.md': '# Effects\n\nText.\n',
    'skills/effects/SKILL.md': skill('effects'),
  });
  const tarball = path.join(work, npm(path.join(work, 'effects'), 'pack', '--pack-destination', work));
  const dir = project({ '@acme/effects': `file:${tarball}` });
  config(dir, { implicit: { '@acme/effects': { skills: true, docs: 'README.md' } } });
  npm(dir, 'install', '--ignore-scripts');
  assert.equal(run(dir, 'sync').status, 0);
  const entry = lock(dir).packages['@acme/effects'];
  assert.equal(entry.implicit, true);
  assert.ok(entry.resolved, 'a tarball URL');
  assert.match(entry.integrity, /^sha512-/);
  const agents = read(dir, 'AGENTS.md');

  // A fresh clone: no install, no copies.
  for (const rel of ['node_modules', '.harnesspm', '.claude', '.agents']) fs.rmSync(path.join(dir, rel), { recursive: true, force: true });
  const fetched = run(dir, 'fetch');
  assert.equal(fetched.status, 0, fetched.stderr);
  assert.match(fetched.stdout, /fetched 1 package \(@acme\/effects 4\.2\.1\)/);
  assert.equal(read(dir, '.harnesspm/docs/acme-effects/README.md'), '# Effects\n\nText.\n');
  assert.equal(read(dir, 'AGENTS.md'), agents, 'fetch changes no committed file');
});
