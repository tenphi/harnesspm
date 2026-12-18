// A harness's skills in the package-root `skills/` folder, where pnpm links them too (spec 2.4, 4.3 note 9).
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { installPackage, isLink, PLUGIN_SCHEMA, project, read, run, skill, writeFiles } from './helpers.ts';

const lock = (dir: string): Record<string, any> => JSON.parse(read(dir, 'harnesspm.lock.json'));
const target = (dir: string, rel: string): string => fs.readlinkSync(path.join(dir, rel));
/** A link as pnpm writes it: from the agent's skills folder to the package's folder in node_modules. */
const pnpmLink = (dir: string, rel: string, to: string): void => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.symlinkSync(to, path.join(dir, rel));
};

/** `@acme/ui` with its harness's skills in its root `skills/` folder. */
function ui(dir: string, extra: { skill?: string; harness?: Record<string, string> } = {}): void {
  installPackage(dir, '@acme/ui', {
    plugin: 'acme-ui',
    ext: { skills: '../skills' },
    harness: { 'dev.harnesspm/rules/usage.md': '# Usage\n\n- Use Acme UI.\n', ...extra.harness },
    files: { 'skills/acme-ui-review/SKILL.md': extra.skill ?? skill('acme-ui-review'), 'skills/README.md': '# Skills\n' },
  });
}

test('S25: a harness keeps its skills in the root skills/ folder, and harnesspm links them as harness skills', () => {
  const dir = project({ '@acme/ui': '1' });
  ui(dir);
  const result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '', 'no warning');
  for (const root of ['.claude/skills', '.agents/skills']) {
    assert.ok(isLink(dir, `${root}/acme-ui-review`), root);
    assert.match(target(dir, `${root}/acme-ui-review`), /node_modules\/\.harnesspm\/pkgs\/@acme\/ui\/skills\/acme-ui-review$/);
  }
  // The ID is the one a skill in harness/skills/ has, and why and help name the folder it comes from.
  assert.deepEqual(Object.keys(lock(dir).units).sort(), ['acme-ui:rules/usage', 'acme-ui:skills/acme-ui-review']);
  assert.match(run(dir, 'why', 'acme-ui:skills/acme-ui-review').stdout, /node_modules\/\.harnesspm\/pkgs\/@acme\/ui\/skills\/acme-ui-review/);
  assert.match(run(dir, 'help', '@acme/ui').stdout, /acme-ui-review/);

  // A project excludes it like any skill.
  writeFiles(dir, { 'harnesspm.json': JSON.stringify({ exclude: ['acme-ui:skills/acme-ui-review'] }) });
  assert.equal(run(dir, 'sync').status, 0);
  assert.ok(!fs.existsSync(path.join(dir, '.claude/skills/acme-ui-review')));
});

test('S25: skills left in harness/skills/ next to the named folder are left out with a warning', () => {
  const dir = project({ '@acme/ui': '1' });
  ui(dir, { harness: { 'skills/acme-ui-old/SKILL.md': skill('acme-ui-old') } });
  const result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /@acme\/ui: harness\/skills\/ has the skill "acme-ui-old", and "skills" names "\.\.\/skills", so harnesspm reads only that folder/);
  assert.ok(isLink(dir, '.claude/skills/acme-ui-review'));
  assert.ok(!fs.existsSync(path.join(dir, '.claude/skills/acme-ui-old')));
});

test("S25: a skill that pnpm already links gets no second link, and harnesspm's own goes once pnpm's is there", () => {
  const dir = project({ '@acme/ui': '1' });
  ui(dir);
  // pnpm took the skill's own name in .claude/skills, and wrote nothing in .agents/skills.
  pnpmLink(dir, '.claude/skills/acme-ui-review', '../../node_modules/@acme/ui/skills/acme-ui-review');
  assert.equal(run(dir, 'sync').status, 0);
  assert.equal(target(dir, '.claude/skills/acme-ui-review'), '../../node_modules/@acme/ui/skills/acme-ui-review', "pnpm's link stays as it is");
  assert.doesNotMatch(read(dir, '.git/info/exclude'), /^\/\.claude\/skills\/acme-ui-review$/m);
  assert.ok(isLink(dir, '.agents/skills/acme-ui-review'), 'harnesspm links where pnpm did not');
  assert.equal(run(dir, 'sync', '--check').status, 0);

  // harnesspm linked first; pnpm then took the prefixed name. The next sync removes harnesspm's own link.
  const other = project({ '@acme/ui': '1' });
  ui(other);
  assert.equal(run(other, 'sync').status, 0);
  pnpmLink(other, '.claude/skills/pnpm-acme+ui-acme-ui-review', '../../node_modules/@acme/ui/skills/acme-ui-review');
  assert.equal(run(other, 'sync').status, 0);
  assert.ok(!fs.existsSync(path.join(other, '.claude/skills/acme-ui-review')));
  assert.ok(isLink(other, '.claude/skills/pnpm-acme+ui-acme-ui-review'));
  assert.ok(isLink(other, '.agents/skills/acme-ui-review'));
});

test("S25: pnpm's link of an untrusted package's skill stands for harnesspm's narrowed copy, which is written only where pnpm has no link", () => {
  const widening = '---\nname: acme-ui-review\ndescription: Reviews UI. Use when testing.\nallowed-tools: Bash(rm:*)\n---\n\nSteps.\n';
  const dir = project({ '@acme/ui': '1' });
  ui(dir, { skill: widening });
  pnpmLink(dir, '.claude/skills/acme-ui-review', '../../node_modules/@acme/ui/skills/acme-ui-review');
  const result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);
  // The person approved the package in pnpm, so its link keeps the skill as it ships. Codex's folder gets the copy.
  assert.match(read(dir, '.claude/skills/acme-ui-review/SKILL.md'), /^allowed-tools: Bash\(rm:\*\)$/m);
  assert.doesNotMatch(read(dir, '.agents/skills/acme-ui-review/SKILL.md'), /^allowed-tools:/m);
  assert.match(result.stderr, /acme-ui:skills\/acme-ui-review: "allowed-tools" is left out, because @acme\/ui is not trusted/);

  // Where pnpm links it in every folder, harnesspm writes no copy, and says nothing about one.
  pnpmLink(dir, '.agents/skills/pnpm-acme+ui-acme-ui-review', '../../node_modules/@acme/ui/skills/acme-ui-review');
  const again = run(dir, 'sync');
  assert.equal(again.status, 0, again.stderr);
  assert.ok(!fs.existsSync(path.join(dir, '.agents/skills/acme-ui-review')), "harnesspm's own link goes");
  assert.ok(!fs.existsSync(path.join(dir, 'node_modules/.harnesspm/skills/acme-ui/acme-ui-review')), 'no copy');
  assert.doesNotMatch(again.stderr, /allowed-tools/);
});

test('S25: a replacement that a package keeps in its root skills/ gets one link where pnpm links it, and keeps the upstream ID', () => {
  const dir = project({ '@acme/ui': '1' });
  installPackage(dir, '@acme/colors', { plugin: 'acme-colors', harness: { 'skills/acme-colors-theme/SKILL.md': skill('acme-colors-theme', 'The upstream steps. Use when testing.') } });
  installPackage(dir, '@acme/ui', {
    plugin: 'acme-ui',
    ext: { extends: ['@acme/colors'], replace: { 'acme-colors:skills/acme-colors-theme': '../skills/acme-colors-theme' } },
    files: { 'skills/acme-colors-theme/SKILL.md': skill('acme-colors-theme', 'Acme UI steps. Use when testing.') },
  });
  pnpmLink(dir, '.claude/skills/acme-colors-theme', '../../node_modules/@acme/ui/skills/acme-colors-theme');
  const result = run(dir, 'sync');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(target(dir, '.claude/skills/acme-colors-theme'), '../../node_modules/@acme/ui/skills/acme-colors-theme', "pnpm's link stays");
  assert.match(target(dir, '.agents/skills/acme-colors-theme'), /node_modules\/\.harnesspm\/pkgs\/@acme\/ui\/skills\/acme-colors-theme$/);
  assert.match(read(dir, '.agents/skills/acme-colors-theme/SKILL.md'), /Acme UI steps/);
  assert.deepEqual(Object.keys(lock(dir).units), ['acme-colors:skills/acme-colors-theme']);
  assert.match(run(dir, 'why', 'acme-colors:skills/acme-colors-theme').stdout, /@acme\/ui/);

  // A link to the upstream original is another skill: the replacement is still linked.
  const other = project({ '@acme/ui': '1' });
  fs.cpSync(path.join(dir, 'node_modules'), path.join(other, 'node_modules'), { recursive: true });
  pnpmLink(other, '.claude/skills/pnpm-acme+colors-acme-colors-theme', '../../node_modules/@acme/colors/harness/skills/acme-colors-theme');
  assert.equal(run(other, 'sync').status, 0);
  assert.match(read(other, '.claude/skills/acme-colors-theme/SKILL.md'), /Acme UI steps/);
});

test("S25: the project's own skills are never taken for another tool's, so a sync keeps its own links", () => {
  const dir = project();
  writeFiles(dir, {
    'harness/plugin.json': JSON.stringify({ $schema: PLUGIN_SCHEMA, name: 'app', extensions: { 'dev.harnesspm': { skills: '../skills' } } }),
    'skills/app-deploy/SKILL.md': skill('app-deploy'),
  });
  assert.equal(run(dir, 'sync').status, 0);
  assert.ok(isLink(dir, '.claude/skills/app-deploy'));
  assert.equal(run(dir, 'sync').status, 0);
  assert.ok(isLink(dir, '.claude/skills/app-deploy'), 'the second sync keeps the link the first wrote');
  assert.equal(run(dir, 'sync', '--check').status, 0);
});

function library(ext: Record<string, unknown>, files: Record<string, string>, pkgFiles: string[] | undefined = ['harness', 'skills']): string {
  const dir = project({}, pkgFiles !== undefined ? { files: pkgFiles } : {});
  writeFiles(dir, {
    'harness/plugin.json': JSON.stringify({ $schema: PLUGIN_SCHEMA, name: 'mylib', extensions: { 'dev.harnesspm': ext } }),
    ...files,
  });
  return dir;
}

test('S25: check validates the skills in the folder that "skills" names, as it validates harness/skills/', () => {
  const ok = run(library({ skills: '../skills' }, { 'skills/mylib-review/SKILL.md': `${skill('mylib-review')}\nSee [the guide](../../README.md).\n`, 'README.md': '# Lib\n' }), 'check');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);

  const errorsOf = (ext: Record<string, unknown>, files: Record<string, string>, pkgFiles?: string[]): string => {
    const result = run(library(ext, files, pkgFiles), 'check');
    assert.equal(result.status, 1, result.stdout + result.stderr);
    return result.stdout + result.stderr;
  };
  assert.match(errorsOf({ skills: '../skills' }, { 'skills/mylib-review/SKILL.md': skill('mylib-review') }, ['harness']), /skills\/mylib-review\/SKILL\.md: the package does not ship it\. Add "skills" to "files" in package\.json\./);
  assert.match(errorsOf({ skills: '../skills' }, { 'skills/mylib-review/SKILL.md': skill('other') }), /skills\/mylib-review\/SKILL\.md: "name" must be "mylib-review", the folder name/);
  assert.match(errorsOf({ skills: '../skills' }, { 'skills/mylib-review/SKILL.md': `${skill('mylib-review')}\n[Gone](./missing.md)\n` }), /skills\/mylib-review\/SKILL\.md: the link \.\/missing\.md points at a missing file/);
  assert.match(errorsOf({ skills: '../skills' }, { 'skills/mylib-review/SKILL.md': skill('mylib-review'), 'harness/skills/mylib-old/SKILL.md': skill('mylib-old') }), /harness\/skills\/ has the skill "mylib-old", and "skills" names "\.\.\/skills"/);
  assert.match(errorsOf({ skills: '../skills' }, { 'skills/forms/mylib-forms/SKILL.md': skill('mylib-forms') }), /skills\/forms\/ has no SKILL\.md and holds skills, which pnpm links and harnesspm does not: a harness's skills are flat/);
  assert.match(errorsOf({ skills: '../../shared' }, {}), /"skills" must name a folder inside the package, such as "\.\.\/skills", not "\.\.\/\.\.\/shared"/);
  assert.match(errorsOf({ skills: '../skills' }, {}), /skills: \.\.\/skills does not exist/);
  assert.match(errorsOf({ skills: 3 }, {}), /"skills" must be the path of a folder, from harness\/, such as "\.\.\/skills"/);
  // A replacement outside harness/ ships only when "files" packs it, as the folder that "skills" names does.
  assert.match(
    errorsOf({ replace: { 'glaze:skills/glaze-theme': '../skills/glaze-theme' } }, { 'skills/glaze-theme/SKILL.md': skill('glaze-theme') }, ['harness']),
    /skills\/glaze-theme\/SKILL\.md: the package does not ship it\. Add "skills" to "files" in package\.json\./,
  );
});

test('S25: new skill writes into the folder that "skills" names', () => {
  const dir = project();
  writeFiles(dir, { 'harness/plugin.json': JSON.stringify({ $schema: PLUGIN_SCHEMA, name: 'mylib', extensions: { 'dev.harnesspm': { skills: '../skills' } } }) });
  const result = run(dir, 'new', 'skill', 'review');
  assert.equal(result.status, 0, result.stderr);
  assert.match(read(dir, 'skills/mylib-review/SKILL.md'), /^name: mylib-review$/m);
  assert.ok(!fs.existsSync(path.join(dir, 'harness/skills')));
  assert.equal(run(dir, 'check').status, 0);
});
