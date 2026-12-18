// Reading one harness package (spec chapter 2).
import * as path from 'node:path';
import type { ImplicitUse } from './config.ts';
import { parseFrontmatter, stringList, tryFrontmatter } from './frontmatter.ts';
import { HarnessError, isDir, isFile, isInside, isRecord, listDir, readJson, readJsonIfExists, readText, realpath, relPosix } from './util.ts';

export const NS = 'dev.harnesspm';
export const PLUGIN_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';

export type Layer = 'dependencies' | 'project' | 'added';

interface ScriptFields {
  description?: string;
  /** The arguments and options the script takes, for `help <tool>` (spec 5.1). */
  usage?: string;
  /** Exit codes that are answers, not failures, such as 1 for "found problems" (spec 5.1, 14.2). */
  answers?: number[];
  allow?: boolean;
}

/** A script runs exactly one of a file in `harness/` and a command in `bin` of the package's own package.json (spec 5.1). */
type ScriptRun =
  | { file: string; bin?: undefined; args?: undefined }
  | {
      file?: undefined;
      /** The name of a command in `bin` of the package's package.json. */
      bin: string;
      /** Arguments that go before the caller's. */
      args?: string[];
    };

export type ScriptDef = ScriptFields & ScriptRun;

export interface Extension {
  extends: string[];
  exclude: string[];
  replace: Record<string, string>;
  patch: Record<string, string>;
  docs?: string;
  /** The folder with the harness's skills, from `harness/`, in place of `harness/skills/`, such as `../skills` (spec 2.4). */
  skills?: string;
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
  /** Valid skills in the package's root `skills/` folder, one level of category folders included. */
  skills: { name: string; dir: string }[];
  /** The docs folder, or the one page when `docs` names a file. */
  docs?: { dir: string; file?: string };
}

const CORE_FIELDS = new Set(['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions']);
const EXT_FIELDS = new Set(['extends', 'exclude', 'replace', 'patch', 'docs', 'skills', 'scripts', 'projects']);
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
  problems.push(...skillsFolderProblems({ dir, harnessDir, ext }));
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

/** The folders in `folder` that hold a SKILL.md: the skills an Agent Plugins client finds there (spec 2.4). */
const skillNames = (folder: string): string[] => listDir(folder).filter((name) => isFile(path.join(folder, name, 'SKILL.md')));

/**
 * The folder with a harness's skills: `harness/skills/`, or the one that `skills` names, such as the package-root
 * `skills/` that pnpm also links (spec 2.4). Undefined when `skills` leaves the package: the harness then has no skills.
 */
export function skillsFolder(pkg: Pick<HarnessPackage, 'dir' | 'harnessDir' | 'ext'>): string | undefined {
  if (pkg.ext.skills === undefined) return path.join(pkg.harnessDir, 'skills');
  const folder = path.resolve(pkg.harnessDir, pkg.ext.skills);
  return isInside(pkg.dir, folder) && folder !== pkg.dir ? folder : undefined;
}

/**
 * What is wrong with the folder that `skills` names (spec 2.4): it leaves the package, or skills are left in
 * `harness/skills/`, which harnesspm then no longer reads. A replacement there is no skill of its own (spec 2.4).
 */
export function skillsFolderProblems(pkg: Pick<HarnessPackage, 'dir' | 'harnessDir' | 'ext'>): string[] {
  if (pkg.ext.skills === undefined) return [];
  const folder = skillsFolder(pkg);
  if (folder === undefined) return [`"skills" must name a folder inside the package, such as "../skills", not "${pkg.ext.skills}"`];
  const own = path.join(pkg.harnessDir, 'skills');
  if (folder === own) return [];
  const replacements = new Set(Object.values(pkg.ext.replace).map((file) => path.resolve(pkg.harnessDir, file)));
  const left = skillNames(own).filter((name) => !replacements.has(path.join(own, name)));
  if (left.length === 0) return [];
  const where = relPosix(pkg.dir, own);
  return [`${where}/ has ${left.length === 1 ? 'the skill' : 'skills'} ${left.map((name) => `"${name}"`).join(', ')}, and "skills" names "${pkg.ext.skills}", so harnesspm reads only that folder. Move ${left.length === 1 ? 'it' : 'them'} there: a harness keeps its skills in one folder.`];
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

/**
 * The skill folders in a package's root `skills/`: `skills/<name>/SKILL.md`, and `skills/<group>/<name>/SKILL.md` when
 * `skills/<group>/` has no SKILL.md of its own. pnpm and TanStack Intent read both (spec 3.8, rule 6).
 */
function skillFolders(dir: string): { folder: string; where: string }[] {
  const skillsDir = path.join(dir, 'skills');
  const found: { folder: string; where: string }[] = [];
  for (const name of listDir(skillsDir)) {
    const folder = path.join(skillsDir, name);
    if (isFile(path.join(folder, 'SKILL.md'))) found.push({ folder, where: `skills/${name}` });
    else for (const child of listDir(folder)) if (isFile(path.join(folder, child, 'SKILL.md'))) found.push({ folder: path.join(folder, child), where: `skills/${name}/${child}` });
  }
  return found;
}

/** Whether a package root ships skills where pnpm and TanStack Intent look for them (spec 3.8). */
export function shipsRootSkills(dir: string): boolean {
  return skillFolders(dir).length > 0;
}

/** The names of the skill folders in a package's root `skills/`, valid or not. */
export function rootSkillNames(dir: string): string[] {
  return skillFolders(dir).map(({ folder }) => path.basename(folder));
}

/**
 * The valid skills in a package's root `skills/` folder. The project cannot fix a dependency's files, so each skill
 * that breaks the Agent Skills format is left out with a problem, which `sync` prints as a warning (spec 3.8, rule 6).
 */
function rootSkills(dir: string, problems: string[]): { name: string; dir: string }[] {
  const skills: { name: string; dir: string }[] = [];
  for (const { folder, where } of skillFolders(dir)) {
    const name = path.basename(folder);
    const { data, error } = tryFrontmatter(readText(path.join(folder, 'SKILL.md')), `${where}/SKILL.md`);
    const problem = error !== undefined
      ? error
      : typeof data['description'] !== 'string' || data['description'].trim() === ''
        ? 'it has no "description"'
        : data['name'] !== name
          ? `its "name" is ${data['name'] === undefined ? 'missing' : `"${String(data['name'])}"`}, and must be its folder's, "${name}"`
          : skills.some((skill) => skill.name === name)
            ? `the package has another skill named "${name}"`
            : undefined;
    if (problem !== undefined) problems.push(`the skill in ${where}/SKILL.md is left out: ${problem}`);
    else skills.push({ name, dir: folder });
  }
  return skills;
}

/** The `.md` and `.mdx` files in a folder and below it. */
function countPages(dir: string): number {
  let count = 0;
  for (const name of listDir(dir)) {
    const full = path.join(dir, name);
    if (isDir(full)) count += countPages(full);
    else if (/\.mdx?$/.test(name)) count++;
  }
  return count;
}

/**
 * Docs that a package without a harness ships, for a hint (spec 3.8): the folder of an `llms.txt` up to three folders
 * deep, else `docs/` or `dist/docs/` with Markdown in it. A person decides whether they are worth the agent's time.
 */
export function shippedDocs(dir: string): { docs: string; pages: number } | undefined {
  const find = (folder: string, depth: number): string | undefined => {
    for (const name of listDir(folder).sort()) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const full = path.join(folder, name);
      if (depth > 0 && name === 'llms.txt' && isFile(full)) return folder;
      if (depth < 3 && isDir(full)) {
        const found = find(full, depth + 1);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  };
  const llms = find(dir, 0);
  for (const folder of llms !== undefined ? [llms] : [path.join(dir, 'docs'), path.join(dir, 'dist', 'docs')]) {
    const pages = countPages(folder);
    if (pages > 0) return { docs: relPosix(dir, folder), pages };
  }
  return undefined;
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

/** The fields of a script (spec 5.1). */
const SCRIPT_FIELDS = new Set(['file', 'bin', 'args', 'description', 'usage', 'answers', 'allow']);

/** What a script runs: its `file`, or its `bin` with `args`. Undefined, with a problem, when that is unclear (spec 5.1). */
function scriptRuns(name: string, def: unknown, problems: string[]): ScriptRun | undefined {
  const fields = isRecord(def) ? def : {};
  const { file, bin, args } = fields;
  if (file === undefined && bin === undefined) {
    problems.push(`script "${name}" needs a "file", a path inside harness/, or a "bin", the name of a command in "bin" of package.json`);
    return undefined;
  }
  if (file !== undefined && bin !== undefined) {
    problems.push(`script "${name}" has both "file" and "bin": keep one`);
    return undefined;
  }
  if (file !== undefined) {
    if (typeof file !== 'string') problems.push(`script "${name}": "file" must be a path inside harness/, such as "./dev.harnesspm/scripts/${name}.mjs"`);
    else if (args !== undefined) problems.push(`script "${name}": "args" goes with "bin" only. A file script gets its arguments from the caller.`);
    else return { file };
    return undefined;
  }
  if (typeof bin !== 'string' || bin === '') {
    problems.push(`script "${name}": "bin" must be the name of a command in "bin" of package.json`);
    return undefined;
  }
  if (args !== undefined && !(Array.isArray(args) && args.every((arg) => typeof arg === 'string'))) {
    problems.push(`script "${name}": "args" must be a list of strings, such as ["inspect"]`);
    return undefined;
  }
  return { bin, ...(args !== undefined && args.length > 0 ? { args: args as string[] } : {}) };
}

/**
 * The commands in `bin` of a package.json, by name (spec 5.1). npm's string form is one command named after the package
 * without its scope: `"bin": "dist/cli.js"` in `@tenphi/glaze` is `glaze`.
 */
export function packageBins(pkgJson: unknown): Record<string, string> {
  if (!isRecord(pkgJson)) return {};
  const bin = pkgJson['bin'];
  if (typeof bin === 'string') {
    const name = typeof pkgJson['name'] === 'string' ? pkgJson['name'].replace(/^@[^/]*\//, '') : '';
    return name !== '' ? { [name]: bin } : {};
  }
  if (!isRecord(bin)) return {};
  return Object.fromEntries(Object.entries(bin).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

/** Where a script's `bin` points: a file inside the package, or why there is none (spec 5.1). */
export type BinTarget = { file: string; rel: string } | { problem: string };

/** Resolves a `bin` from the package.json in the package root `dir`, the folder that holds `harness/`. */
export function binTarget(dir: string, bin: string): BinTarget {
  const raw = readJsonIfExists(path.join(dir, 'package.json'));
  if (raw === undefined) return { problem: `"bin": "${bin}" names a command in the package.json next to harness/, and there is none. A project entry has none of its own, so its scripts use "file"` };
  const bins = packageBins(raw);
  const entry = bins[bin];
  if (entry === undefined) {
    const names = Object.keys(bins);
    // npm names a string `bin` after the package, so without a name it has no command.
    const unnamed = isRecord(raw) && typeof raw['bin'] === 'string';
    const has = names.length > 0 ? `Its commands: ${names.join(', ')}.` : unnamed ? 'Its "bin" is one string, which takes its command\'s name from "name", and package.json has no "name".' : 'package.json has no "bin".';
    return { problem: `"bin": "${bin}" is not a command in "bin" of package.json. ${has}` };
  }
  const file = path.resolve(dir, entry);
  if (!isInside(dir, file) || file === dir) return { problem: `"bin": "${bin}" points to ${entry} in package.json, outside the package, and harnesspm runs only files inside it` };
  return { file, rel: relPosix(dir, file) };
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
        const runs = scriptRuns(name, def, problems);
        // A typo, such as "arg" for "args", would otherwise change what runs without a word (spec 2.3).
        if (isRecord(def)) for (const key of Object.keys(def)) if (!SCRIPT_FIELDS.has(key)) problems.push(`unknown field "${key}" in script "${name}"`);
        // A script whose command is unclear never runs: a wrong command is worse than none.
        if (!isRecord(def) || runs === undefined) continue;
        if (def['usage'] !== undefined && typeof def['usage'] !== 'string') problems.push(`script "${name}": "usage" must be a string`);
        const answers = answerCodes(def['answers']);
        if (answers === undefined) problems.push(`script "${name}": "answers" must be an array of exit codes from 1 to 255`);
        scripts[name] = {
          ...runs,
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
  let skills: string | undefined;
  if (rawExt['skills'] !== undefined) {
    if (typeof rawExt['skills'] === 'string' && rawExt['skills'].trim() !== '') skills = rawExt['skills'];
    else problems.push('"skills" must be the path of a folder, from harness/, such as "../skills"');
  }

  return {
    extends: list('extends'),
    exclude: list('exclude'),
    replace: stringMap(rawExt['replace'], 'replace', problems),
    patch: stringMap(rawExt['patch'], 'patch', problems),
    ...(docs !== undefined ? { docs } : {}),
    ...(skills !== undefined ? { skills } : {}),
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
    const skills: SkillSource[] = pkg.implicit.skills
      .filter((skill) => !skip.has(skill.dir))
      .map(({ name, dir }) => ({ kind: 'skills', id: `${pkg.plugin}:skills/${name}`, name, pkg, dir }));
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
  // `harness/skills/`, or the folder that `skills` names, such as the root `skills/` that pnpm links too (spec 2.4).
  const skillsDir = skillsFolder(pkg);
  const skills: SkillSource[] = (skillsDir === undefined ? [] : skillNames(skillsDir))
    .filter((name) => !skip.has(path.join(skillsDir!, name)))
    .map((name) => ({ kind: 'skills', id: `${pkg.plugin}:skills/${name}`, name, pkg, dir: path.join(skillsDir!, name) }));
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
