// Executable outputs (spec 4.3, 4.4, 5.2–5.4) with trust (spec 6.2) and ownership of shared files (spec 4.7).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { stringify } from 'yaml';
import { AGENTS, WIDENING_AGENT_KEYS, type Agent } from './exec-units.ts';
import type { Lock } from './lock.ts';
import { tomlString } from './render.ts';
import { skillAuthor, type Resolution, type ResolvedPackage } from './resolve.ts';
import { expandBraces, joinPaths, rootPattern, TOOL_EVENTS } from './hook-filter.ts';
import { NPX_ANY, PACKAGE_NAMES, ensureDir, isFile, isRecord, readJsonIfExists, readTextIfExists, shellWord, writeIfChanged, type Runner } from './util.ts';

export type Group = 'team' | 'added';

export interface TrustState {
  trusted: boolean;
  reason?: string;
  /** The person's step that turns the units on. */
  action?: string;
}

/** Trust of a package's executable units (spec 6.2). The project and added harnesses are trusted. */
export function trustOf(pkg: ResolvedPackage, res: Resolution, lock: Lock | undefined): TrustState {
  if (pkg.layer !== 'dependencies') return { trusted: true };
  const value = res.config.trust[pkg.name];
  if (value === true) return { trusted: true };
  if (value === 'pin') {
    const approved = lock?.packages[pkg.name]?.approved;
    if (approved === undefined || approved === pkg.version) return { trusted: true };
    return { trusted: false, reason: `version ${pkg.version} is not approved; approved: ${approved}`, action: `A person runs \`${NPX_ANY} approve ${pkg.name}\`.` };
  }
  // Trust is the person's decision (spec 6.2). The action says who acts, so an agent does not take it as its next step.
  return { trusted: false, reason: 'not trusted', action: `A person runs \`${NPX_ANY} approve\` in their own terminal, which asks whether to trust it, or adds "${pkg.name}": true to "trust" in harnesspm.json.` };
}

export interface HookEntry {
  event: string;
  matcher?: string;
  /** Claude Code's `if`: one permission rule, such as `Edit(//app/**\/*.ts)`, that a tool call must match (spec 5.2). */
  if?: string;
  command: string;
  timeout?: number;
  /** Runs in the background: the agent does not wait for it (spec 14.4). */
  async?: boolean;
  /** harnesspm's own notice that the project's hooks are off. It runs no package code, so it grants nothing (spec 5.2). */
  notice?: true;
}

/** Claude Code tools whose `if` pattern matches the file path. `MultiEdit` is legacy: current versions have no such tool. */
const IF_TOOLS = ['Read', 'Edit', 'Write', 'NotebookEdit'];

/**
 * The tools of a Claude Code matcher that an `if` condition can narrow by file, or undefined when the matcher can match
 * another tool: a regular expression, every tool, or a name such as `Bash`. A matcher of only letters, digits, `_`, `-`,
 * spaces, `,` and `|` is a list of exact names.
 */
function fileTools(matcher: string | undefined): string[] | undefined {
  if (matcher === undefined || !/^[\w\s,|-]+$/.test(matcher)) return undefined;
  const names = matcher.split(/[|,]/).map((n) => n.trim()).filter((n) => n !== '');
  if (names.some((n) => !IF_TOOLS.includes(n) && n !== 'MultiEdit')) return undefined;
  const tools = IF_TOOLS.filter((t) => names.includes(t));
  return tools.length > 0 ? tools : undefined;
}

/**
 * Claude Code's `if` conditions for a hook that runs only for files in `root` that match `patterns`: one per tool and
 * pattern, because `if` holds one rule and reads no braces (spec 5.2). `//` anchors a pattern at an absolute path, so
 * the conditions hold wherever the session starts, also in a parent folder (spec 4.10). Undefined when no condition can
 * say it: an event without a tool, a matcher that can match another tool, Windows, or a path that the rule syntax reads
 * as a pattern.
 */
export function ifConditions(event: string, matcher: string | undefined, root: string, patterns: string[]): string[] | undefined {
  if (process.platform === 'win32' || !TOOL_EVENTS.includes(event)) return undefined;
  const tools = fileTools(matcher);
  if (tools === undefined || !root.startsWith('/') || /[*?[\]{}()\\!#\s]/.test(root)) return undefined;
  const rules = [...new Set(patterns.flatMap(expandBraces).map(rootPattern))];
  if (rules.some((p) => /[()]/.test(p))) return undefined;
  const base = root.endsWith('/') ? root.slice(0, -1) : root;
  return tools.flatMap((tool) => rules.map((p) => `${tool}(/${base}/${p})`));
}

/** The words that pass a hook's `paths` to the runner, which checks them where no `if` condition can (spec 5.2). */
const pathsFlag = (paths: string[] | undefined): string => (paths !== undefined ? ` --paths ${shellWord(joinPaths(paths))}` : '');

/** The text of the notice that a project's hooks are off, for `SessionStart` (spec 5.2). */
export const offNotice = (projectDir: string): string => `harnesspm: the hooks of ${projectDir} are off until its dependencies are installed.`;

/** A `SessionStart` entry that says, once per session, that the hooks are off while `cli` is missing (spec 5.2). */
export const noticeEntry = (cli: string, text: string): HookEntry => ({ event: 'SessionStart', command: `[ -f ${shellWord(cli)} ] || echo ${shellWord(text)}`, notice: true });

export interface ExecEntries {
  claude: { allow: string[]; deny: string[]; ask: string[]; hooks: HookEntry[]; mcp: Record<string, Record<string, unknown>> };
  codex: { hooks: HookEntry[]; rules: string[]; mcp: Record<string, Record<string, unknown>> };
  /** Sub-agent files: absolute path → content. */
  agentFiles: Map<string, string>;
  /** Executable units that are not written because their package is not trusted. */
  pending: string[];
  warnings: string[];
}

export function emptyEntries(): ExecEntries {
  return { claude: { allow: [], deny: [], ask: [], hooks: [], mcp: {} }, codex: { hooks: [], rules: [], mcp: {} }, agentFiles: new Map(), pending: [], warnings: [] };
}

export function tomlValue(value: unknown): string | undefined {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    const items = value.map(tomlValue);
    return items.every((i) => i !== undefined) ? `[${items.join(', ')}]` : undefined;
  }
  if (isRecord(value)) {
    const items = Object.entries(value).map(([k, v]) => [k, tomlValue(v)] as const);
    return items.every(([, v]) => v !== undefined) ? `{ ${items.map(([k, v]) => `${JSON.stringify(k)} = ${v}`).join(', ')} }` : undefined;
  }
  return undefined;
}

export function tomlTables(prefix: string, tables: Record<string, Record<string, unknown>>): string {
  return Object.entries(tables)
    .map(([name, table]) => {
      const lines = Object.entries(table).flatMap(([k, v]) => {
        const value = tomlValue(v);
        return value === undefined ? [] : [`${k} = ${value}`];
      });
      return `[${prefix}.${JSON.stringify(name)}]\n${lines.join('\n')}`;
    })
    .join('\n\n');
}

/** Words of a command prefix, for Claude Code's Bash rules. */
const bashRule = (words: string[]): string => `Bash(${words.join(' ')} *)`;
const codexRule = (words: string[], decision: string): string => `prefix_rule(pattern = ${JSON.stringify(words)}, decision = "${decision}")`;

/**
 * The entries that `packages` ask for. `npx` lists the prefixes that the agent types: `npx -y @harnesspm/cli`, and
 * for a project's scripts also the bare `npx harnesspm`, which some packages' text still types. Allow rules use them, so they match the
 * command. `runner`
 * starts hooks and MCP servers, which nobody types, so it can start the installed CLI file, which is faster (spec 5.2).
 */
export function desiredEntries(
  res: Resolution,
  packages: Set<ResolvedPackage>,
  trust: (pkg: ResolvedPackage) => TrustState,
  where: {
    claudeAgents: string;
    codexAgents: string;
    npx: (pkg: ResolvedPackage) => string[];
    runner: (pkg: ResolvedPackage) => Runner;
    /** The project's folder, as an absolute real path, for Claude Code's `if` conditions and the notice. None at user level. */
    root?: string;
  },
): ExecEntries {
  const entries = emptyEntries();
  const mine = <T extends { pkg: ResolvedPackage }>(units: T[]): T[] => units.filter((u) => packages.has(u.pkg));
  const pendingCounts = new Map<ResolvedPackage, Map<string, number>>();
  const pend = (pkg: ResolvedPackage, what: string): void => {
    const counts = pendingCounts.get(pkg) ?? new Map<string, number>();
    counts.set(what, (counts.get(what) ?? 0) + 1);
    pendingCounts.set(pkg, counts);
  };

  // A replaced skill runs the files of the package that replaced it, so that package's trust decides (spec 6.1).
  for (const skill of mine(res.skills)) {
    const author = skillAuthor(skill);
    if (author === undefined || trust(author).trusted) entries.claude.allow.push(`Skill(${skill.name})`);
  }
  for (const script of mine(res.scripts)) {
    if (!trust(script.pkg).trusted) {
      pend(script.pkg, 'script');
      continue;
    }
    if (!script.allow) continue;
    for (const npx of where.npx(script.pkg)) {
      const words = [...npx.split(' '), 'run', `${script.pkg.plugin}:${script.name}`];
      // `Bash(<prefix> *)` also matches the command without arguments (observed with Claude Code 2.1.322).
      entries.claude.allow.push(bashRule(words));
      entries.codex.rules.push(codexRule(words, 'allow'));
    }
  }
  // The CLI file whose absence turns the hooks off, per agent, for the notice (spec 5.2).
  const guarded: Partial<Record<Agent, string>> = {};
  for (const hook of mine(res.hooks)) {
    if (!trust(hook.pkg).trusted) {
      pend(hook.pkg, 'hook');
      continue;
    }
    const runner = where.runner(hook.pkg);
    for (const agent of AGENTS) {
      if (!(agent in hook.matchers)) continue;
      const matcher = hook.matchers[agent];
      const entry: HookEntry = {
        event: hook.event,
        ...(matcher !== undefined ? { matcher } : {}),
        command: `${runner.shell} run --agent ${agent}${pathsFlag(runner.paths ? hook.paths : undefined)} ${hook.pkg.plugin}:${hook.run}`,
        ...(hook.timeout !== undefined ? { timeout: hook.timeout } : {}),
      };
      // Claude Code starts no process for a call that no `if` condition matches. The runner checks `paths` again.
      const conditions = agent === 'claude' && hook.paths !== undefined && where.root !== undefined ? ifConditions(hook.event, matcher, where.root, hook.paths) : undefined;
      for (const condition of conditions ?? [undefined]) entries[agent].hooks.push(condition !== undefined ? { ...entry, if: condition } : entry);
      if (runner.guarded !== undefined) guarded[agent] = runner.guarded;
    }
  }
  if (where.root !== undefined) {
    for (const agent of AGENTS) {
      const cli = guarded[agent];
      if (cli !== undefined) entries[agent].hooks.push(noticeEntry(cli, offNotice(where.root)));
    }
  }
  for (const server of mine(res.mcp)) {
    if (!trust(server.pkg).trusted) {
      pend(server.pkg, 'MCP server');
      continue;
    }
    const name = `${server.pkg.plugin}-${server.name}`;
    const type = server.config['type'];
    for (const agent of AGENTS) {
      let config: Record<string, unknown> | undefined;
      if (type === 'stdio') {
        const [command, ...prefix] = where.runner(server.pkg).argv;
        config = { command, args: [...prefix, 'mcp', '--agent', agent, `${server.pkg.plugin}:${server.name}`] };
        if (agent === 'claude') config = { type: 'stdio', ...config };
      } else if (agent === 'claude') {
        config = { type: type === 'sse' ? 'sse' : 'http', url: server.config['url'], ...(isRecord(server.config['headers']) ? { headers: server.config['headers'] } : {}) };
      } else if (type === 'streamable-http') {
        config = { url: server.config['url'], ...(isRecord(server.config['headers']) ? { http_headers: server.config['headers'] } : {}) };
      } else entries.warnings.push(`${server.id}: Codex has no SSE transport, so the server is written for Claude Code only`);
      if (config) entries[agent].mcp[name] = config;
    }
    entries.claude.allow.push(`mcp__${name}`);
  }
  for (const perms of mine(res.permissions)) {
    for (const words of perms.deny) {
      entries.claude.deny.push(bashRule(words));
      entries.codex.rules.push(codexRule(words, 'forbidden'));
    }
    for (const words of perms.ask) {
      entries.claude.ask.push(bashRule(words));
      entries.codex.rules.push(codexRule(words, 'prompt'));
    }
  }

  // Sub-agents are text, but some agent-specific keys widen what the agent may do (spec 2.6).
  for (const agentUnit of mine(res.agents)) {
    const trusted = trust(agentUnit.pkg).trusted;
    const keys = (agent: Agent): Record<string, unknown> => {
      const source = agent === 'claude' ? agentUnit.claude : agentUnit.codex;
      const result: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(source)) {
        if (!trusted && WIDENING_AGENT_KEYS[agent].includes(key)) entries.warnings.push(`${agentUnit.id}: "${key}" is left out, because ${agentUnit.pkg.name} is not trusted`);
        else result[key] = value;
      }
      return result;
    };
    const note = `Generated by harnesspm from ${agentUnit.id}. To change it, run \`${NPX_ANY} why ${agentUnit.id}\`.`;
    const front = stringify({ name: agentUnit.name, description: agentUnit.description, ...keys('claude') }).trimEnd();
    entries.agentFiles.set(path.join(where.claudeAgents, `${agentUnit.name}.md`), `---\n${front}\n---\n\n<!-- ${note} -->\n\n${agentUnit.body}\n`);
    const codexKeys = Object.entries(keys('codex')).flatMap(([k, v]) => {
      const value = tomlValue(v);
      return value === undefined ? [] : [`${k} = ${value}`];
    });
    entries.agentFiles.set(
      path.join(where.codexAgents, `${agentUnit.name}.toml`),
      `# ${note}\nname = ${JSON.stringify(agentUnit.name)}\ndescription = ${JSON.stringify(agentUnit.description)}\n${codexKeys.map((l) => `${l}\n`).join('')}developer_instructions = ${tomlString(agentUnit.body)}\n`,
    );
  }

  for (const [pkg, counts] of pendingCounts) {
    const what = [...counts].map(([kind, n]) => `${n} ${kind}${n === 1 ? '' : 's'}`).join(', ');
    const state = trust(pkg);
    entries.pending.push(`${pkg.name}: ${what} (${state.reason}). ${state.action}`);
  }
  return entries;
}

// ---------- applying entries to shared files, with ownership ----------

interface Owned {
  claude: { allow: string[]; deny: string[]; ask: string[]; hooks: HookEntry[]; mcp: string[] };
  codex: { hooks: HookEntry[]; mcp: Record<string, Record<string, unknown>>; rules: string[] };
  agentFiles: string[];
}

const emptyOwned = (): Owned => ({ claude: { allow: [], deny: [], ask: [], hooks: [], mcp: [] }, codex: { hooks: [], mcp: {}, rules: [] }, agentFiles: [] });

type StateFile = Partial<Record<Group, Owned>>;

function readOwned(stateFile: string): StateFile {
  const raw = readJsonIfExists(stateFile);
  return isRecord(raw) && isRecord(raw['exec']) ? (raw['exec'] as StateFile) : {};
}

function writeOwned(stateFile: string, state: StateFile): void {
  const raw = readJsonIfExists(stateFile);
  const data = isRecord(raw) ? raw : {};
  data['exec'] = state;
  ensureDir(path.dirname(stateFile));
  writeIfChanged(stateFile, `${JSON.stringify(data, null, 2)}\n`);
}

/** The repository's entries that hook runs granted while it was not in its reviewed state, and why (spec 6.2, rule 4; 13.13). */
export interface HookGrant {
  entries: string[];
  why: string;
}

export function readHookGrant(stateFile: string): HookGrant | undefined {
  const raw = readJsonIfExists(stateFile);
  const grant = isRecord(raw) ? raw['hookGrant'] : undefined;
  if (!isRecord(grant) || !Array.isArray(grant['entries']) || typeof grant['why'] !== 'string') return undefined;
  return { entries: grant['entries'].filter((entry): entry is string => typeof entry === 'string'), why: grant['why'] };
}

/** Records what hook runs granted, or clears it with `undefined`. Keeps the rest of the state file. */
export function writeHookGrant(stateFile: string, grant: HookGrant | undefined): void {
  const raw = readJsonIfExists(stateFile);
  const data = isRecord(raw) ? raw : {};
  if (grant === undefined && data['hookGrant'] === undefined) return;
  if (grant === undefined) delete data['hookGrant'];
  else data['hookGrant'] = grant;
  ensureDir(path.dirname(stateFile));
  writeIfChanged(stateFile, `${JSON.stringify(data, null, 2)}\n`);
}

const hookKey = (h: HookEntry): string => `${h.event}\u0000${h.matcher ?? ''}\u0000${h.if ?? ''}\u0000${h.command}`;

/** The package names as one regular expression group, such as `(?:@harnesspm\/cli|@tenphi\/harnesspm)`. */
const NAMES = `(?:${PACKAGE_NAMES.map((n) => n.replaceAll('/', String.raw`\/`)).join('|')})`;

/**
 * What a hook command of harnesspm runs, without the runner prefix, such as `harnesspm run --agent claude kit:check`.
 * The prefix is one of the forms that `runner` writes, matched as whole shell words: the bare `npx harnesspm` that earlier versions wrote,
 * `npx -y @harnesspm/cli`, `node` with the installed CLI file, or the project's `.bin/harnesspm` that 0.5.0 wrote. The
 * earlier package name, `@tenphi/harnesspm`, counts too, until 1.0 (spec 10.1). A path is quoted when it needs it.
 */
const LOCAL_CLI = String.raw`\/node_modules\/(?:\.bin\/harnesspm|${NAMES}\/[\w./-]+\.js)`;
const CLI_WORD = String.raw`(?:[\w@%+=:,./-]*${LOCAL_CLI}|'(?:[^']|'\\'')*${LOCAL_CLI}')`;
/** The prefix, with the test that ends the command while the CLI file is missing (spec 5.2), which 0.19 added. */
const RUNNER_PREFIX = new RegExp(String.raw`^(?:\[ -f ${CLI_WORD} \] \|\| exit 0; )?(?:npx harnesspm|npx -y ${NAMES}|(?:node )?${CLI_WORD}) `);
/** The patterns that `run` checks for a hook (spec 5.2): they only skip calls. */
const PATHS_WORDS = / --paths (?:'(?:[^']|'\\'')*'|\S+)/;
const hookTask = (command: string): string => command.replace(RUNNER_PREFIX, 'harnesspm ');

/**
 * What a hook grants. A new runner prefix, such as the installed CLI file in place of npx or the test for it, grants
 * nothing new. Neither do `paths` and `if`, which only skip calls of the same script.
 */
const grantKey = (h: HookEntry): string => `${h.event}\u0000${h.matcher ?? ''}\u0000${hookTask(h.command).replace(PATHS_WORDS, '')}`;

/** Keeps what a model run may keep: entries it already had. Returns the entries and what is held back. */
function limit<T>(wanted: T[], had: T[], key: (t: T) => string, widen: boolean): { kept: T[]; held: T[] } {
  if (widen) return { kept: wanted, held: [] };
  const before = new Set(had.map(key));
  return { kept: wanted.filter((w) => before.has(key(w))), held: wanted.filter((w) => !before.has(key(w))) };
}

const isAllowRule = (rule: string): boolean => rule.includes('decision = "allow"');

/**
 * What an allow rule grants. The npx prefixes run the same unit, so the form that tool lines use now,
 * `npx -y @harnesspm/cli run`, grants nothing new where `npx harnesspm run` or the earlier
 * `npx -y @tenphi/harnesspm run` was allowed, until 1.0 (spec 5.4, 10.1).
 */
const ALLOW_NPX = new RegExp(String.raw`npx -y ${NAMES} run `);
const ALLOW_WORDS = new RegExp(String.raw`\["npx","-y","${NAMES}","run",`);
const allowKey = (rule: string): string => rule.replace(ALLOW_NPX, 'npx harnesspm run ').replace(ALLOW_WORDS, '["npx","harnesspm","run",');

/** A Codex rule as the words it matches, such as `npx harnesspm run kit:probe`. */
function ruleWords(rule: string): string {
  try {
    return (JSON.parse(/pattern = (\[.*?\]), decision/.exec(rule)?.[1] ?? '') as string[]).join(' ');
  } catch {
    return rule;
  }
}

/**
 * The widening entries that a run may write: all of them for a person, a setup script or a hook, and for the agent's
 * model only those it had before (spec 6.2, rule 4). `held` names the rest. `sync` writes with it, and `status` and
 * `doctor` preview it, so all three list the same entries.
 */
function widening(entries: ExecEntries, prev: Owned, widen: boolean) {
  // A notice runs no package code, so any run may write it, along with the hooks it is about.
  const hooks = (wanted: HookEntry[], had: HookEntry[]) => {
    const limited = limit(wanted.filter((h) => !h.notice), had, grantKey, widen);
    return { kept: [...limited.kept, ...(limited.kept.length > 0 ? wanted.filter((h) => h.notice) : [])], held: limited.held };
  };
  const allow = limit(entries.claude.allow, prev.claude.allow, allowKey, widen);
  const claudeHooks = hooks(entries.claude.hooks, prev.claude.hooks);
  const claudeMcpNames = limit(Object.keys(entries.claude.mcp), prev.claude.mcp, (s) => s, widen);
  const codexHooks = hooks(entries.codex.hooks, prev.codex.hooks);
  const codexMcpNames = limit(Object.keys(entries.codex.mcp), Object.keys(prev.codex.mcp), (s) => s, widen);
  const codexAllow = limit(entries.codex.rules.filter(isAllowRule), prev.codex.rules.filter(isAllowRule), allowKey, widen);
  // A hook with `if` conditions is several entries that differ only in `if`: one line says it.
  const once = (hooks: HookEntry[]): HookEntry[] => hooks.filter((h, i) => hooks.findIndex((o) => hookKey({ ...o, if: '' }) === hookKey({ ...h, if: '' })) === i);
  const held = [
    ...allow.held.map((a) => `allow ${a}`),
    ...once(claudeHooks.held).map((h) => `Claude Code hook: ${hookTask(h.command)}`),
    ...claudeMcpNames.held.map((n) => `Claude Code MCP server ${n}`),
    ...once(codexHooks.held).map((h) => `Codex hook: ${hookTask(h.command)}`),
    ...codexMcpNames.held.map((n) => `Codex MCP server ${n}`),
    ...codexAllow.held.map((r) => `Codex allow rule: ${ruleWords(r)}`),
  ];
  return { allow, claudeHooks, claudeMcpNames, codexHooks, codexMcpNames, codexAllow, held };
}

type JsonHooks = Record<string, { matcher?: string; hooks?: { type?: string; if?: string; command?: string; timeout?: number; async?: boolean }[] }[]>;

/**
 * Replaces the owned hook entries in an agent's hooks object. An entry that is there already is not added again, so a
 * state file that is missing, such as the first one of a project below the git root, never doubles a hook.
 */
function mergeHooks(hooks: JsonHooks, previous: HookEntry[], next: HookEntry[]): JsonHooks {
  // An owned entry that stays keeps its place, so several owners of one file, such as the projects below a parent
  // folder (spec 4.10), do not move each other's entries on every sync.
  const wanted = new Map(next.map((entry) => [hookKey(entry), entry]));
  const owned = new Set(previous.map(hookKey));
  const handlerOf = (entry: HookEntry) => ({
    type: 'command',
    ...(entry.if !== undefined ? { if: entry.if } : {}),
    command: entry.command,
    ...(entry.timeout !== undefined ? { timeout: entry.timeout } : {}),
    ...(entry.async ? { async: true } : {}),
  });
  const keyOf = (event: string, g: JsonHooks[string][number], h: NonNullable<JsonHooks[string][number]['hooks']>[number]): string =>
    hookKey({ event, ...(g.matcher !== undefined ? { matcher: g.matcher } : {}), ...(h.if !== undefined ? { if: h.if } : {}), command: h.command ?? '' });
  const result: JsonHooks = {};
  const present = new Set<string>();
  for (const [event, groups] of Object.entries(hooks)) {
    const kept = groups
      .map((g) => ({
        ...g,
        hooks: (g.hooks ?? [])
          .filter((h) => !owned.has(keyOf(event, g, h)) || wanted.has(keyOf(event, g, h)))
          .map((h) => (owned.has(keyOf(event, g, h)) ? handlerOf(wanted.get(keyOf(event, g, h))!) : h)),
      }))
      .filter((g) => g.hooks.length > 0);
    for (const g of kept) for (const h of g.hooks) present.add(keyOf(event, g, h));
    if (kept.length > 0) result[event] = kept;
  }
  // New entries of one event and matcher share a group, such as the handlers of one hook with `if` conditions.
  const added = new Map<string, NonNullable<JsonHooks[string][number]['hooks']>>();
  for (const entry of next) {
    if (present.has(hookKey(entry))) continue;
    present.add(hookKey(entry));
    const group = `${entry.event}\u0000${entry.matcher ?? ''}`;
    const handlers = added.get(group);
    if (handlers !== undefined) {
      handlers.push(handlerOf(entry));
      continue;
    }
    const list = (result[entry.event] ??= []);
    const created = { ...(entry.matcher !== undefined ? { matcher: entry.matcher } : {}), hooks: [handlerOf(entry)] };
    added.set(group, created.hooks);
    list.push(created);
  }
  return result;
}

function editJson(file: string, edit: (data: Record<string, unknown>) => void): boolean {
  const raw = readJsonIfExists(file);
  const data = isRecord(raw) ? raw : {};
  const before = JSON.stringify(data);
  edit(data);
  if (JSON.stringify(data) === before) return false;
  if (Object.keys(data).length === 0) {
    fs.rmSync(file, { force: true });
    return true;
  }
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  return true;
}

function setList(holder: Record<string, unknown>, key: string, previous: string[], next: string[]): void {
  const current = Array.isArray(holder[key]) ? (holder[key] as unknown[]).filter((v): v is string => typeof v === 'string') : [];
  const kept = current.filter((v) => !previous.includes(v));
  const result = [...kept, ...next.filter((v) => !kept.includes(v))];
  if (result.length > 0) holder[key] = result;
  else delete holder[key];
}

export interface Targets {
  claudeSettings: string;
  /** ~/.claude.json and, for local scope, the project key inside it. */
  claudeJson: string;
  claudeProject?: string;
  codexHooks: string;
  codexRules: string;
  stateFile: string;
  /** False when the repository tracks that agent's files, so harnesspm leaves them alone. */
  writeClaude?: boolean;
  writeCodex?: boolean;
}

export interface Applied {
  changed: string[];
  /** Entries a model run could not add (spec 6.2, rule 4). */
  held: string[];
  /** Codex MCP servers owned by every group, for the caller to write into a Codex config. */
  codexMcp: Record<string, Record<string, unknown>>;
  /** Files the outputs wrote, for .git/info/exclude. */
  files: string[];
}

/** The entries that a sync by the agent's model would hold back now, without writing anything. */
export function heldEntries(group: Group, entries: ExecEntries, stateFile: string): string[] {
  return widening(entries, readOwned(stateFile)[group] ?? emptyOwned(), false).held;
}

export function applyEntries(group: Group, entries: ExecEntries, targets: Targets, widen: boolean): Applied {
  const state = readOwned(targets.stateFile);
  const prev = state[group] ?? emptyOwned();
  const writeClaude = targets.writeClaude !== false;
  const writeCodex = targets.writeCodex !== false;
  const changed: string[] = [];
  const files: string[] = [];

  const { allow, claudeHooks, claudeMcpNames, codexHooks, codexMcpNames, codexAllow, held } = widening(entries, prev, widen);
  // A model run never removes a restriction either.
  const keepRestrictions = (next: string[], before: string[]): string[] => (widen ? next : [...new Set([...next, ...before])]);
  const deny = keepRestrictions(entries.claude.deny, prev.claude.deny);
  const ask = keepRestrictions(entries.claude.ask, prev.claude.ask);
  const codexRestrict = keepRestrictions(entries.codex.rules.filter((r) => !isAllowRule(r)), prev.codex.rules.filter((r) => !isAllowRule(r)));

  // Claude Code settings: permissions and hooks.
  if (
    writeClaude &&
    editJson(targets.claudeSettings, (data) => {
      const permissions = isRecord(data['permissions']) ? data['permissions'] : {};
      setList(permissions, 'allow', prev.claude.allow, allow.kept);
      setList(permissions, 'deny', prev.claude.deny, deny);
      setList(permissions, 'ask', prev.claude.ask, ask);
      if (Object.keys(permissions).length > 0) data['permissions'] = permissions;
      else delete data['permissions'];
      const hooks = mergeHooks(isRecord(data['hooks']) ? (data['hooks'] as JsonHooks) : {}, prev.claude.hooks, claudeHooks.kept);
      if (Object.keys(hooks).length > 0) data['hooks'] = hooks;
      else delete data['hooks'];
    })
  ) changed.push(targets.claudeSettings);
  if (isFile(targets.claudeSettings)) files.push(targets.claudeSettings);

  // Claude Code MCP servers: ~/.claude.json, at user scope or in the project's local scope.
  const claudeMcp = Object.fromEntries(claudeMcpNames.kept.map((n) => [n, entries.claude.mcp[n]!]));
  if (writeClaude && (Object.keys(claudeMcp).length > 0 || prev.claude.mcp.length > 0)) {
    if (
      editJson(targets.claudeJson, (data) => {
        let holder: Record<string, unknown> = data;
        if (targets.claudeProject !== undefined) {
          const projects = isRecord(data['projects']) ? data['projects'] : {};
          holder = isRecord(projects[targets.claudeProject]) ? (projects[targets.claudeProject] as Record<string, unknown>) : {};
          projects[targets.claudeProject] = holder;
          data['projects'] = projects;
        }
        const servers = isRecord(holder['mcpServers']) ? holder['mcpServers'] : {};
        for (const name of prev.claude.mcp) delete servers[name];
        Object.assign(servers, claudeMcp);
        if (Object.keys(servers).length > 0) holder['mcpServers'] = servers;
        else delete holder['mcpServers'];
        if (targets.claudeProject !== undefined && Object.keys(holder).length === 0) delete (data['projects'] as Record<string, unknown>)[targets.claudeProject];
        if (isRecord(data['projects']) && Object.keys(data['projects']).length === 0) delete data['projects'];
      })
    ) changed.push(targets.claudeJson);
  }

  // Codex hooks.json, owned entries only.
  if (writeCodex && (codexHooks.kept.length > 0 || prev.codex.hooks.length > 0)) {
    if (
      editJson(targets.codexHooks, (data) => {
        const hooks = mergeHooks(isRecord(data['hooks']) ? (data['hooks'] as JsonHooks) : {}, prev.codex.hooks, codexHooks.kept);
        if (Object.keys(hooks).length > 0) data['hooks'] = hooks;
        else delete data['hooks'];
      })
    ) changed.push(targets.codexHooks);
    if (isFile(targets.codexHooks)) files.push(targets.codexHooks);
  }

  const codexMcp = Object.fromEntries(codexMcpNames.kept.map((n) => [n, entries.codex.mcp[n]!]));
  const nextOwned: Owned = {
    claude: writeClaude ? { allow: allow.kept, deny, ask, hooks: claudeHooks.kept, mcp: claudeMcpNames.kept } : prev.claude,
    codex: writeCodex ? { hooks: codexHooks.kept, mcp: codexMcp, rules: [...codexAllow.kept, ...codexRestrict] } : prev.codex,
    agentFiles: [...entries.agentFiles.keys()].sort(),
  };

  // Codex rules: one file that all groups share.
  const nextState: StateFile = { ...state, [group]: nextOwned };
  const allRules = [...new Set(Object.values(nextState).flatMap((o) => o?.codex.rules ?? []))];
  if (!writeCodex) {
    // The repository owns its Codex files.
  } else if (allRules.length > 0) {
    if (writeIfChanged(targets.codexRules, `# Generated by \`harnesspm sync\`. Do not edit.\n${allRules.join('\n')}\n`)) changed.push(targets.codexRules);
    files.push(targets.codexRules);
  } else if (isFile(targets.codexRules)) {
    fs.rmSync(targets.codexRules);
    changed.push(targets.codexRules);
  }

  // Sub-agent files.
  for (const [file, content] of entries.agentFiles) {
    if (!writeCodex && file.endsWith('.toml')) continue;
    if (writeIfChanged(file, content)) changed.push(file);
    files.push(file);
  }
  for (const old of prev.agentFiles) {
    if (!entries.agentFiles.has(old) && isFile(old) && (readTextIfExists(old) ?? '').includes('Generated by harnesspm from')) {
      fs.rmSync(old);
      changed.push(old);
    }
  }

  writeOwned(targets.stateFile, nextState);
  const allCodexMcp = Object.assign({}, ...Object.values(nextState).map((o) => o?.codex.mcp ?? {})) as Record<string, Record<string, unknown>>;
  return { changed, held, codexMcp: allCodexMcp, files };
}
