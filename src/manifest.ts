// Reading one harness package (spec chapter 2).
import * as path from 'node:path';
import type { ImplicitUse } from './config.ts';
import { parseFrontmatter, stringList, tryFrontmatter } from './frontmatter.ts';
import { HarnessError, isDir, isFile, isInside, isRecord, listDir, readJson, readJsonIfExists, readText, realpath } from './util.ts';

export const NS = 'dev.harnesspm';
export const PLUGIN_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';

export type Layer = 'dependencies' | 'project' | 'added';

export interface ScriptDef {
  file: string;
  description?: string;
  /** The arguments and options the script takes, for `help <tool>` (spec 5.1). */
  usage?: string;
  /** Exit codes that are answers, not failures, such as 1 for "found problems" (spec 5.1, 14.2). */
  answers?: number[];
  allow?: boolean;
}

export interface Extension {
  extends: string[];
  exclude: string[];
  replace: Record<string, string>;
  patch: Record<string, string>;
  docs?: string;
  scripts: Record<string, ScriptDef>;
  projects: Record<string, string>;
}

export interface HarnessPackage {
  /** npm package name, or the project's package name for its own harness. */
  name: string;
  version: string;
  plugin: string;
  description?: string;
  repository?: string;
  /** Package root, as a real path. */
  dir: string;
  harnessDir: string;
  ext: Extension;
  layer: Layer;
  /** Problems that `harnesspm check` reports. `sync` prints them as warnings. */
  problems: string[];
  /** Set for a package without a harness that the project lists in `implicit` (spec 3.8). */
  implicit?: ImplicitHarness;
}

/** What harnesspm found of an implicit harness: only skills and docs (spec 3.8, rule 3). */
export interface ImplicitHarness {
  use: ImplicitUse;
  /** Valid skill folders in the package's root `skills/`, by name. */
  skills: string[];
  /** The docs folder, or the one page when `docs` names a file. */
  docs?: { dir: string; file?: string };
}

const CORE_FIELDS = new Set(['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions']);
const EXT_FIELDS = new Set(['extends', 'exclude', 'replace', 'patch', 'docs', 'scripts', 'projects']);
const PLUGIN_NAME = /^[a-z0-9][a-z0-9.-]*$/;

function stringMap(value: unknown, field: string, problems: string[]): Record<string, string> {
  if (value === undefined) return {};
  if (isRecord(value) && Object.values(value).every((v) => typeof v === 'string')) return value as Record<string, string>;
  problems.push(`"${field}" must map strings to strings`);
  return {};
}

function repositoryUrl(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (isRecord(value) && typeof value['url'] === 'string') return value['url'];
  return undefined;
}

/** Reads `<dir>/harness/plugin.json`. Returns undefined when the folder has no harness. */
export function loadHarnessPackage(dir: string, layer: Layer): HarnessPackage | undefined {
  const harnessDir = path.join(dir, 'harness');
  const manifestFile = path.join(harnessDir, 'plugin.json');
  if (!isFile(manifestFile)) return undefined;
  const manifest = readJson(manifestFile);
  if (!isRecord(manifest)) throw new HarnessError(`${manifestFile} must be a JSON object`);
  const pkgJson = readJsonIfExists(path.join(dir, 'package.json'));
  const pkg = isRecord(pkgJson) ? pkgJson : {};
  const problems: string[] = [];

  if (manifest['$schema'] !== PLUGIN_SCHEMA) problems.push(`"$schema" must be "${PLUGIN_SCHEMA}"`);
  for (const key of Object.keys(manifest)) if (!CORE_FIELDS.has(key)) problems.push(`unknown field "${key}" in plugin.json`);
  const plugin = manifest['name'];
  if (typeof plugin !== 'string' || !PLUGIN_NAME.test(plugin)) {
    throw new HarnessError(`${manifestFile}: "name" must be lowercase letters, digits, "-" and "."`);
  }

  const ext = parseExtension(manifest, problems);
  const version = typeof manifest['version'] === 'string' ? manifest['version'] : typeof pkg['version'] === 'string' ? pkg['version'] : '0.0.0';
  const description = typeof manifest['description'] === 'string' ? manifest['description'] : undefined;
  const repository = repositoryUrl(manifest['repository']) ?? repositoryUrl(pkg['repository']);
  return {
    name: typeof pkg['name'] === 'string' ? pkg['name'] : path.basename(dir),
    version,
    plugin,
    ...(description !== undefined ? { description } : {}),
    ...(repository !== undefined ? { repository } : {}),
    dir,
    harnessDir,
    ext,
    layer,
    problems,
  };
}

/**
 * The plugin name of a package without a harness: its npm name without a leading `@`, with `/` and every character a
 * plugin name does not allow replaced by `-` (spec 3.8, rule 4). `@tanstack/react-router` is `tanstack-react-router`.
 */
export function implicitPluginName(name: string): string {
  const plugin = name.replace(/^@/, '').toLowerCase().replace(/[^a-z0-9.-]/g, '-').replace(/^[^a-z0-9]+/, '');
  if (!PLUGIN_NAME.test(plugin)) throw new HarnessError(`"${name}" gives no valid plugin name. Remove it from "implicit" in harnesspm.json.`);
  return plugin;
}

/** Whether a package root has `skills/<name>/SKILL.md`, the folder that pnpm and TanStack Intent read (spec 3.8). */
export function shipsRootSkills(dir: string): boolean {
  const skillsDir = path.join(dir, 'skills');
  return listDir(skillsDir).some((name) => isFile(path.join(skillsDir, name, 'SKILL.md')));
}

/**
 * The valid skills in a package's root `skills/` folder. The project cannot fix a dependency's files, so each skill
 * that breaks the Agent Skills format is left out with a problem, which `sync` prints as a warning (spec 3.8, rule 6).
 */
function rootSkills(dir: string, problems: string[]): string[] {
  const skillsDir = path.join(dir, 'skills');
  const skills: string[] = [];
  for (const name of listDir(skillsDir)) {
    const folder = path.join(skillsDir, name);
    const file = path.join(folder, 'SKILL.md');
    const where = `skills/${name}`;
    if (!isFile(file)) {
      // Category folders, such as skills/<group>/<name>/SKILL.md, which pnpm reads too (spec 13.12).
      if (listDir(folder).some((child) => isFile(path.join(folder, child, 'SKILL.md')))) problems.push(`${where}/ holds skills in deeper folders, which harnesspm does not read: left out`);
      continue;
    }
    const { data, error } = tryFrontmatter(readText(file), `${where}/SKILL.md`);
    const problem = error !== undefined
      ? error
      : typeof data['description'] !== 'string' || data['description'].trim() === ''
        ? 'it has no "description"'
        : data['name'] !== name
          ? `its "name" is ${data['name'] === undefined ? 'missing' : `"${String(data['name'])}"`}, and must be its folder's, "${name}"`
          : undefined;
    if (problem !== undefined) problems.push(`the skill in ${where}/SKILL.md is left out: ${problem}`);
    else skills.push(name);
  }
  return skills;
}

/** The docs that `implicit` names: a folder, or one `.md` or `.mdx` file, inside the package (spec 3.8). */
function implicitDocs(dir: string, rel: string, version: string, problems: string[]): ImplicitHarness['docs'] {
  const target = path.resolve(dir, rel);
  const fix = 'Check "implicit" in harnesspm.json.';
  if (!isInside(dir, target) || target === dir) {
    problems.push(`"docs" in "implicit" must name a folder or a file inside the package, not "${rel}". ${fix}`);
    return undefined;
  }
  if (!isDir(target) && !isFile(target)) {
    problems.push(`version ${version} has no "${rel}", which "implicit" names as its docs. An upgrade may have moved it. ${fix}`);
    return undefined;
  }
  const real = realpath(target);
  if (!isInside(dir, real)) {
    problems.push(`"${rel}", which "implicit" names as its docs, links outside the package. ${fix}`);
    return undefined;
  }
  if (isDir(real)) return { dir: real };
  if (/\.mdx?$/.test(real)) return { dir: path.dirname(real), file: real };
  problems.push(`"${rel}", which "implicit" names as its docs, is not a folder or a .md or .mdx file. ${fix}`);
  return undefined;
}

/**
 * Reads a package without a harness as an implicit harness: its skills and docs only, as `use` says (spec 3.8).
 * Problems with its files are the package's, so they are warnings, not errors.
 */
export function loadImplicitPackage(dir: string, use: ImplicitUse): HarnessPackage {
  const raw = readJsonIfExists(path.join(dir, 'package.json'));
  const pkg = isRecord(raw) ? raw : {};
  const name = typeof pkg['name'] === 'string' ? pkg['name'] : path.basename(dir);
  const version = typeof pkg['version'] === 'string' ? pkg['version'] : '0.0.0';
  const problems: string[] = [];
  const skills = use.skills ? rootSkills(dir, problems) : [];
  if (use.skills && skills.length === 0 && problems.length === 0) problems.push(`version ${version} has no skills/<name>/SKILL.md, which "implicit" asks for. Check "implicit" in harnesspm.json.`);
  const docs = use.docs !== undefined ? implicitDocs(dir, use.docs, version, problems) : undefined;
  const description = typeof pkg['description'] === 'string' ? pkg['description'] : undefined;
  const repository = repositoryUrl(pkg['repository']);
  return {
    name,
    version,
    plugin: implicitPluginName(name),
    ...(description !== undefined ? { description } : {}),
    ...(repository !== undefined ? { repository } : {}),
    dir,
    // No harness/ folder. Nothing reads files from here but the skills and docs above.
    harnessDir: dir,
    ext: { extends: [], exclude: [], replace: {}, patch: {}, scripts: {}, projects: {} },
    layer: 'dependencies',
    problems,
    implicit: { use, skills, ...(docs ? { docs } : {}) },
  };
}

/** A script's `answers`: sorted exit codes from 1 to 255. Absent is `[]`; undefined means the value is invalid. */
function answerCodes(value: unknown): number[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((code) => Number.isInteger(code) && code >= 1 && code <= 255)) return undefined;
  return [...new Set(value as number[])].sort((a, b) => a - b);
}

/** Reads `extensions["dev.harnesspm"]` of a manifest. Problems go into `problems`. */
export function parseExtension(manifest: Record<string, unknown>, problems: string[]): Extension {
  const extensions = manifest['extensions'];
  const rawExt = isRecord(extensions) && isRecord(extensions[NS]) ? extensions[NS] : {};
  for (const key of Object.keys(rawExt)) if (!EXT_FIELDS.has(key)) problems.push(`unknown field "${key}" in extensions["${NS}"]`);

  const list = (field: string): string[] => {
    const value = rawExt[field];
    if (value === undefined) return [];
    const result = stringList(value);
    if (!result || typeof value === 'string') {
      problems.push(`"${field}" must be an array of strings`);
      return [];
    }
    return result;
  };

  const scripts: Record<string, ScriptDef> = {};
  if (rawExt['scripts'] !== undefined) {
    if (!isRecord(rawExt['scripts'])) problems.push('"scripts" must be an object');
    else {
      for (const [name, def] of Object.entries(rawExt['scripts'])) {
        if (!isRecord(def) || typeof def['file'] !== 'string') {
          problems.push(`script "${name}" needs a "file"`);
          continue;
        }
        if (def['usage'] !== undefined && typeof def['usage'] !== 'string') problems.push(`script "${name}": "usage" must be a string`);
        const answers = answerCodes(def['answers']);
        if (answers === undefined) problems.push(`script "${name}": "answers" must be an array of exit codes from 1 to 255`);
        scripts[name] = {
          file: def['file'],
          ...(typeof def['description'] === 'string' ? { description: def['description'] } : {}),
          // An empty `usage` is declared too: the script takes no arguments (spec 5.1).
          ...(typeof def['usage'] === 'string' ? { usage: def['usage'].trim() } : {}),
          ...(answers !== undefined && answers.length > 0 ? { answers } : {}),
          ...(def['allow'] === true ? { allow: true } : {}),
        };
      }
    }
  }

  let docs: string | undefined;
  if (rawExt['docs'] !== undefined) {
    if (typeof rawExt['docs'] === 'string') docs = rawExt['docs'];
    else problems.push('"docs" must be a path');
  }

  return {
    extends: list('extends'),
    exclude: list('exclude'),
    replace: stringMap(rawExt['replace'], 'replace', problems),
    patch: stringMap(rawExt['patch'], 'patch', problems),
    ...(docs !== undefined ? { docs } : {}),
    scripts,
    projects: stringMap(rawExt['projects'], 'projects', problems),
  };
}

export type Activation = 'always' | 'file' | 'demand';

export interface RuleSource {
  kind: 'rules';
  id: string;
  name: string;
  pkg: HarnessPackage;
  file: string;
}

export interface SkillSource {
  kind: 'skills';
  id: string;
  name: string;
  pkg: HarnessPackage;
  dir: string;
}

export interface DocsSource {
  kind: 'docs';
  id: string;
  pkg: HarnessPackage;
  dir: string;
  /** Set when the docs are one page, such as an implicit harness's README.md (spec 3.8). `dir` is then its folder. */
  file?: string;
}

export interface PackageUnits {
  rules: RuleSource[];
  skills: SkillSource[];
  docs?: DocsSource;
}

/** Finds a package's units. Files and folders in `skip` (replacements and patches) are not units. */
export function discoverUnits(pkg: HarnessPackage, skip: Set<string>): PackageUnits {
  if (pkg.implicit) {
    // Only skills and docs, and nothing always on (spec 3.8, rule 3).
    const skillsDir = path.join(pkg.dir, 'skills');
    const skills: SkillSource[] = pkg.implicit.skills
      .filter((name) => !skip.has(path.join(skillsDir, name)))
      .map((name) => ({ kind: 'skills', id: `${pkg.plugin}:skills/${name}`, name, pkg, dir: path.join(skillsDir, name) }));
    const docs = pkg.implicit.docs;
    return { rules: [], skills, ...(docs ? { docs: { kind: 'docs' as const, id: `${pkg.plugin}:docs`, pkg, ...docs } } : {}) };
  }
  const rulesDir = path.join(pkg.harnessDir, NS, 'rules');
  const rules: RuleSource[] = listDir(rulesDir)
    .filter((f) => f.endsWith('.md') && !skip.has(path.join(rulesDir, f)))
    .map((f) => {
      const name = f.slice(0, -3);
      return { kind: 'rules', id: `${pkg.plugin}:rules/${name}`, name, pkg, file: path.join(rulesDir, f) };
    });
  const skillsDir = path.join(pkg.harnessDir, 'skills');
  const skills: SkillSource[] = listDir(skillsDir)
    .filter((f) => isFile(path.join(skillsDir, f, 'SKILL.md')) && !skip.has(path.join(skillsDir, f)))
    .map((name) => ({ kind: 'skills', id: `${pkg.plugin}:skills/${name}`, name, pkg, dir: path.join(skillsDir, name) }));
  const units: PackageUnits = { rules, skills };
  if (pkg.ext.docs !== undefined) {
    const dir = path.resolve(pkg.harnessDir, pkg.ext.docs);
    if (isDir(dir)) units.docs = { kind: 'docs', id: `${pkg.plugin}:docs`, pkg, dir };
  }
  return units;
}

export interface RuleMeta {
  activation: Activation;
  description?: string;
  paths?: string[];
  title: string;
  body: string;
}

/** Reads a rule's activation from its frontmatter (spec 2.5). */
export function ruleMeta(text: string, fallbackTitle: string, file: string): RuleMeta {
  const { data, body } = parseFrontmatter(text, file);
  const description = typeof data['description'] === 'string' ? data['description'] : undefined;
  const paths = stringList(data['paths']);
  const activation: Activation = paths ? 'file' : description !== undefined ? 'demand' : 'always';
  const titleMatch = /^#\s+(.+?)\s*$/m.exec(body);
  return {
    activation,
    ...(description !== undefined ? { description } : {}),
    ...(paths ? { paths } : {}),
    title: titleMatch ? titleMatch[1]! : fallbackTitle,
    body,
  };
}

export function readRule(file: string): string {
  return readText(file);
}
