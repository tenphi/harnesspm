// Which hook calls end before harnesspm resolves anything (spec 5.2): a call whose file the hook's `paths` rule out, and
// a call from a parent folder about a file outside the project (spec 4.10). cli.ts loads this file before the rest of
// harnesspm, so it imports only Node.js.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The events whose JSON names the tool's input, and so a file. `paths` only applies to them (spec 5.2). */
export const TOOL_EVENTS = ['PreToolUse', 'PostToolUse', 'PermissionRequest'];

/** The positions in `text` of the commas outside braces that no backslash escapes. */
function topCommas(text: string): number[] {
  const commas: number[] = [];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (c === '{') depth++;
    else if (c === '}' && depth > 0) depth--;
    else if (c === ',' && depth === 0) commas.push(i);
  }
  return commas;
}

function splitAt(text: string, positions: number[]): string[] {
  const parts: string[] = [];
  let start = 0;
  for (const at of positions) {
    parts.push(text.slice(start, at));
    start = at + 1;
  }
  parts.push(text.slice(start));
  return parts;
}

/** The value of `--paths`: the hook's patterns, joined by commas. A comma outside braces is escaped. */
export function joinPaths(patterns: string[]): string {
  return patterns.map((p) => splitAt(p, topCommas(p)).join('\\,')).join(',');
}

/** The patterns of a `--paths` value. A comma inside braces, such as in `*.{ts,tsx}`, does not split. */
export function splitPaths(value: string): string[] {
  return splitAt(value, topCommas(value)).filter((p) => p !== '');
}

/** A pattern with braces as the patterns it stands for: `*.{ts,tsx}` is `*.ts` and `*.tsx`. Braces without a comma stay. */
export function expandBraces(pattern: string): string[] {
  let depth = 0;
  let start = -1;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') i++;
    else if (c === '{') {
      if (depth++ === 0) start = i;
    } else if (c === '}' && depth > 0 && --depth === 0) {
      const body = pattern.slice(start + 1, i);
      const commas = topCommas(body);
      if (commas.length === 0) continue;
      const head = pattern.slice(0, start);
      const tail = pattern.slice(i + 1);
      return splitAt(body, commas).flatMap((part) => expandBraces(`${head}${part}${tail}`));
    }
  }
  return [pattern];
}

/**
 * A pattern from the project root, as rule `paths` read (spec 2.5): a leading `/` anchors it at the root, and any other
 * pattern also matches at any depth. The result has no leading `/`.
 */
export function rootPattern(pattern: string): string {
  if (pattern.startsWith('/')) return pattern.slice(1);
  return pattern.startsWith('**/') ? pattern : `**/${pattern}`;
}

/** One pattern without braces as a regular expression on a path with `/` separators. */
function patternSource(pattern: string): string {
  let source = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i]!;
    if (c === '*' && pattern[i + 1] === '*' && (i === 0 || pattern[i - 1] === '/') && (i + 2 === pattern.length || pattern[i + 2] === '/')) {
      // `**/` is any number of folders, a final `**` everything below.
      if (pattern[i + 2] === '/') {
        source += '(?:[^/]*/)*';
        i += 2;
      } else {
        source += '.*';
        i += 1;
      }
    } else if (c === '*') {
      source += '[^/]*';
      while (pattern[i + 1] === '*') i++;
    } else if (c === '?') source += '[^/]';
    else if (c === '[' && bracket(pattern, i) !== undefined) {
      // A class, as in gitignore: `[!…]` negates it, and no class matches `/`.
      const end = bracket(pattern, i)!;
      const negated = /^[!^]/.test(pattern.slice(i + 1, end));
      // A `]` first is a plain character, which a regular expression needs escaped.
      const body = pattern.slice(i + (negated ? 2 : 1), end).replace(/^\]/, '\\]');
      source += negated ? `[^/${body}]` : `(?!/)[${body}]`;
      i = end;
    } else if (c === '\\' && i + 1 < pattern.length) {
      source += pattern[i + 1]!.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
      i++;
    } else source += c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  return source;
}

/** The end of a class that starts at `start`, `[abc]` or `[!abc]`, or undefined when the `[` is a plain character. */
function bracket(pattern: string, start: number): number | undefined {
  const first = /[!^]/.test(pattern[start + 1] ?? '') ? start + 2 : start + 1;
  const end = pattern.indexOf(']', first + 1);
  return end > first ? end : undefined;
}

function pathsRegExp(patterns: string[]): RegExp {
  return new RegExp(`^(?:${patterns.flatMap(expandBraces).map((p) => patternSource(rootPattern(p))).join('|')})$`);
}

/** Whether `rel`, a path from the project root with `/` separators, matches one of the hook's patterns. */
export function matchesPaths(rel: string, patterns: string[]): boolean {
  return patterns.length > 0 && pathsRegExp(patterns).test(rel);
}

/** What is wrong with a pattern, for `check`, or undefined when nothing is. */
export function patternProblem(pattern: string): string | undefined {
  if (/(?:^|[^\\])(?:\\\\)*\\$/.test(pattern)) return 'ends with a backslash';
  try {
    pathsRegExp([pattern]);
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

let input: Buffer | undefined;

/** The hook's JSON on stdin, read once, so a check and then the script both have it. Nothing when there is none. */
export function hookInput(): Buffer {
  if (input === undefined) {
    try {
      input = fs.readFileSync(0);
    } catch {
      input = Buffer.alloc(0);
    }
  }
  return input;
}

/** The hook's JSON as an object, or an empty one. */
export function hookPayload(data: Buffer): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(data.toString('utf8'));
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The file that a hook's JSON names, such as the one an `Edit` changed, as an absolute path: `tool_input.file_path` or `notebook_path`. */
export function namedFile(data: Buffer): string | undefined {
  const payload = hookPayload(data);
  const tool = payload['tool_input'];
  if (tool === null || typeof tool !== 'object') return undefined;
  const file = (tool as Record<string, unknown>)['file_path'] ?? (tool as Record<string, unknown>)['notebook_path'];
  if (typeof file !== 'string' || file === '') return undefined;
  return path.resolve(typeof payload['cwd'] === 'string' ? payload['cwd'] : process.cwd(), file);
}

/** Whether `p` is `dir` or inside it, with links resolved on both sides. */
function within(dir: string, p: string): boolean {
  const rel = path.relative(realish(dir), realish(p));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/** A path with its links resolved. A file that does not exist yet, such as one a `Write` creates, keeps its own name. */
export function realish(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    const parent = path.dirname(p);
    return parent === p ? p : path.join(realish(parent), path.basename(p));
  }
}

/** The project that a hook names: the nearest folder up from `dir` with a harnesspm.json, inside its git repository. */
export function hookProject(dir: string): string | undefined {
  for (let at = dir; ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, 'harnesspm.json'))) return at;
    if (fs.existsSync(path.join(at, '.git')) || path.dirname(at) === at) return undefined;
  }
}

/**
 * Whether a hook call ends before its script starts (spec 5.2): the file its JSON names is outside `paths`, or, for a
 * hook from outside the project (`outside`), outside the project. A call that names no file, such as a Codex
 * `apply_patch`, goes on: the script decides.
 */
export function skipsHook(projectDir: string, data: Buffer, options: { paths?: string[]; outside: boolean }): boolean {
  if (options.paths === undefined && !options.outside) return false;
  const file = namedFile(data);
  if (file === undefined) return false;
  // The file as the agent names it, and through its links: a link inside the project, such as a shared folder, or a
  // project opened through a link, must not skip a call that an `if` condition let through.
  const rels = [...new Set([path.relative(path.resolve(projectDir), file), path.relative(realish(projectDir), realish(file))])].filter(
    (rel) => rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)),
  );
  if (rels.length === 0) return true;
  if (options.paths === undefined) return false;
  try {
    return !rels.some((rel) => matchesPaths(rel.split(path.sep).join('/'), options.paths!));
  } catch {
    // A pattern that is not valid (`check` reports it) skips nothing.
    return false;
  }
}

/** The options of `run` and `mcp` before the unit: `--agent <agent>`, and for hooks `--paths <patterns>`. */
export interface UnitCall {
  agent?: string;
  paths?: string[];
  ref?: string;
  args: string[];
}

export function parseUnitCall(rest: string[]): UnitCall {
  const call: UnitCall = { args: [] };
  let i = 0;
  for (; ; i += 2) {
    if (rest[i] === '--agent') call.agent = rest[i + 1];
    else if (rest[i] === '--paths') call.paths = splitPaths(rest[i + 1] ?? '');
    else break;
  }
  call.ref = rest[i];
  call.args = rest.slice(i + 1);
  if (call.args[0] === '--') call.args.shift();
  return call;
}

/**
 * Whether a hook's call of `run` ends here, before cli.ts loads the rest of harnesspm (spec 5.2). Anything it cannot
 * tell, such as a project without a harnesspm.json, goes on to `run`, which checks again.
 */
export function skipsHookCall(argv: string[], cwd = process.cwd()): boolean {
  const named = argv[0] === '-C' && argv[1] !== undefined;
  const rest = named ? argv.slice(2) : argv;
  if (rest[0] !== 'run') return false;
  const call = parseUnitCall(rest.slice(1));
  if (call.agent === undefined) return false;
  const projectDir = hookProject(named ? path.resolve(argv[1]!) : cwd);
  if (projectDir === undefined) return false;
  const outside = named && !within(projectDir, cwd);
  if (call.paths === undefined && !outside) return false;
  return skipsHook(projectDir, hookInput(), { ...(call.paths !== undefined ? { paths: call.paths } : {}), outside });
}
