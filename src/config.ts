// harnesspm.json (spec 3.7).
import * as path from 'node:path';
import { stringList } from './frontmatter.ts';
import { parseTelemetry, type TelemetryConfig } from './telemetry.ts';
import { HarnessError, PACKAGE_NAME, isRecord, readJsonIfExists, readTextIfExists, writeIfChanged } from './util.ts';

export const CONFIG_FILE = 'harnesspm.json';
export const CONFIG_SCHEMA = `https://unpkg.com/${PACKAGE_NAME}/schema/harnesspm.schema.json`;

export type TrustValue = true | 'pin';

/** What a project uses of a dependency without a harness (spec 3.8). */
export interface ImplicitUse {
  /** Use every `skills/<name>/SKILL.md` at the package root. */
  skills: boolean;
  /** A folder, or a `.md` or `.mdx` file, in the package, from its root. */
  docs?: string;
}

export interface ProjectConfig {
  exclude: string[];
  replace: Record<string, string>;
  patch: Record<string, string>;
  trust: Record<string, TrustValue>;
  /** Dependencies without a harness, and what to use of each (spec 3.8). */
  implicit: Record<string, ImplicitUse>;
  /** Events and their handler (spec chapter 14). Undefined when telemetry is off. */
  telemetry?: TelemetryConfig;
  warnings: string[];
}

const FIELDS = new Set(['$schema', 'exclude', 'replace', 'patch', 'trust', 'implicit', 'telemetry']);

export function emptyConfig(): ProjectConfig {
  return { exclude: [], replace: {}, patch: {}, trust: {}, implicit: {}, warnings: [] };
}

/** Validates `implicit`: package name → `{ "skills": true, "docs": "<path>" }`, both optional (spec 3.8). */
function parseImplicit(value: unknown, warnings: string[]): Record<string, ImplicitUse> {
  if (value === undefined) return {};
  const shape = `{ "skills": true, "docs": "<path in the package>" }`;
  if (!isRecord(value)) throw new HarnessError(`${CONFIG_FILE}: "implicit" must map package names to ${shape}`);
  const result: Record<string, ImplicitUse> = {};
  for (const [name, entry] of Object.entries(value)) {
    const where = `${CONFIG_FILE}: "implicit" for "${name}"`;
    if (!isRecord(entry)) throw new HarnessError(`${where} must be ${shape}`);
    for (const key of Object.keys(entry)) if (key !== 'skills' && key !== 'docs') throw new HarnessError(`${where} has an unknown field "${key}". Use ${shape}.`);
    const skills = entry['skills'];
    const docs = entry['docs'];
    if (skills !== undefined && typeof skills !== 'boolean') throw new HarnessError(`${where}: "skills" must be true or false`);
    if (docs !== undefined && (typeof docs !== 'string' || docs.trim() === '')) throw new HarnessError(`${where}: "docs" must be a path in the package, such as "docs" or "README.md"`);
    if (skills !== true && docs === undefined) warnings.push(`${where} uses nothing: add "skills": true or "docs": "<path>"`);
    result[name] = { skills: skills === true, ...(typeof docs === 'string' ? { docs } : {}) };
  }
  return result;
}

/**
 * Adds packages to "trust" in harnesspm.json, for a person's `approve` (spec 6.2). Keeps the other fields, their order and
 * the file's indent, so the pull request shows only the new entries.
 */
export function addTrust(projectDir: string, entries: Record<string, TrustValue>): void {
  const file = path.join(projectDir, CONFIG_FILE);
  const text = readTextIfExists(file) ?? '{}';
  const raw: unknown = JSON.parse(text);
  if (!isRecord(raw)) throw new HarnessError(`${file} must be a JSON object`);
  raw['trust'] = { ...(isRecord(raw['trust']) ? raw['trust'] : {}), ...entries };
  const indent = /^\{\r?\n(\s+)/.exec(text)?.[1] ?? '  ';
  writeIfChanged(file, `${JSON.stringify(raw, null, indent)}\n`);
}

export function readConfig(projectDir: string): ProjectConfig {
  const file = path.join(projectDir, CONFIG_FILE);
  return configFrom(readJsonIfExists(file) ?? {}, file);
}

/** The configuration in a parsed `harnesspm.json`, such as one that `git show` read. `file` names it in errors. */
export function configFrom(raw: unknown, file: string): ProjectConfig {
  if (!isRecord(raw)) throw new HarnessError(`${file} must be a JSON object`);
  const warnings: string[] = [];
  for (const key of Object.keys(raw)) if (!FIELDS.has(key)) warnings.push(`${CONFIG_FILE}: unknown field "${key}"`);
  const map = (field: string): Record<string, string> => {
    const value = raw[field];
    if (value === undefined) return {};
    if (isRecord(value) && Object.values(value).every((v) => typeof v === 'string')) return value as Record<string, string>;
    throw new HarnessError(`${CONFIG_FILE}: "${field}" must map strings to strings`);
  };
  const exclude = raw['exclude'] === undefined ? [] : stringList(raw['exclude']);
  if (!exclude) throw new HarnessError(`${CONFIG_FILE}: "exclude" must be an array of strings`);
  const trust: Record<string, TrustValue> = {};
  if (raw['trust'] !== undefined) {
    if (!isRecord(raw['trust'])) throw new HarnessError(`${CONFIG_FILE}: "trust" must be an object`);
    for (const [name, value] of Object.entries(raw['trust'])) {
      if (value === true || value === 'pin') trust[name] = value;
      else throw new HarnessError(`${CONFIG_FILE}: trust for "${name}" must be true or "pin"`);
    }
  }
  const implicit = parseImplicit(raw['implicit'], warnings);
  const telemetry = parseTelemetry(raw['telemetry']);
  return { exclude, replace: map('replace'), patch: map('patch'), trust, implicit, ...(telemetry ? { telemetry } : {}), warnings };
}
