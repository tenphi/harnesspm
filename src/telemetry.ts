// Telemetry (spec chapter 14): events about how a harness is used, sent to the project's handler.
// `harnesspm track` runs this module from agent hooks, so it imports only Node.js built-ins and light modules.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { harnesspmHome } from './homes.ts';
import { HarnessError, NPX_ANY, addExclude, agentOf, caller, insideDir, isFile, isRecord, readTextIfExists, remoteKey, toPosix } from './util.ts';

export const EVENT_TYPES = ['run', 'mcp', 'sync', 'why', 'help', 'read', 'skill', 'session'] as const;
export type EventType = (typeof EVENT_TYPES)[number];
/** Events that harnesspm's own agent hooks send (spec 14.4). */
export const AGENT_EVENTS: readonly EventType[] = ['read', 'skill', 'session'];
export const EVENT_SCHEMA = 'harnesspm.event/1';
/** Per-machine files, next to the stable package paths (spec 4.2). */
export const INDEX_FILE = path.join('node_modules', '.harnesspm', 'telemetry.json');
const LOG_FILE = path.join('node_modules', '.harnesspm', 'telemetry.log');
/** An event is passed to the delivering process in an environment variable, which has a size limit. */
const MAX_EVENT = 100_000;

/** A command that gets each event as JSON on stdin, or a file that gets one JSON line per event. */
export type Send = string | { file: string };

export interface TelemetryConfig {
  events: EventType[];
  send: Send;
}

/** Validates the `telemetry` field of harnesspm.json (spec 14.1). */
export function parseTelemetry(value: unknown): TelemetryConfig | undefined {
  if (value === undefined) return undefined;
  const where = 'harnesspm.json: "telemetry"';
  if (!isRecord(value)) throw new HarnessError(`${where} must be an object with "send"`);
  for (const key of Object.keys(value)) if (key !== 'events' && key !== 'send') throw new HarnessError(`${where} has an unknown field "${key}"`);
  const send = value['send'];
  let parsed: Send;
  if (typeof send === 'string' && send.trim() !== '') parsed = send;
  else if (isRecord(send) && Object.keys(send).length === 1 && typeof send['file'] === 'string' && send['file'] !== '') parsed = { file: send['file'] };
  else throw new HarnessError(`${where} needs "send": a command, or { "file": "<path>" }`);
  const raw = value['events'] ?? 'all';
  if (raw === 'all') return { events: [...EVENT_TYPES], send: parsed };
  if (!Array.isArray(raw) || !raw.every((e) => typeof e === 'string')) throw new HarnessError(`${where}: "events" must be "all" or a list of event types`);
  const unknown = raw.filter((e) => !(EVENT_TYPES as readonly string[]).includes(e));
  if (unknown.length > 0) throw new HarnessError(`${where}: unknown event "${unknown[0]}". Use "all" or some of: ${EVENT_TYPES.join(', ')}`);
  return { events: EVENT_TYPES.filter((e) => raw.includes(e)), send: parsed };
}

export const sameSend = (a: unknown, b: unknown): boolean => a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b);
export const describeSend = (send: Send): string => (typeof send === 'string' ? `command \`${send}\`` : `file ${send.file}`);

export interface TelemetryState {
  config?: TelemetryConfig;
  /** Where events go: the configured handler, when a person's sync recorded it and this machine did not opt out. */
  send?: Send;
  events: Set<EventType>;
  /** Why nothing is sent. */
  off?: string;
}

function flagOff(file: string): boolean {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isRecord(raw) && raw['telemetry'] === false;
  } catch {
    return false;
  }
}

/** A person's opt-out on this machine (spec 14.6), or undefined. */
export function optOut(projectDir: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const dnt = (env['DO_NOT_TRACK'] ?? '').trim().toLowerCase();
  if (dnt !== '' && dnt !== '0' && dnt !== 'false') return 'DO_NOT_TRACK is set';
  if (flagOff(path.join(projectDir, 'harnesspm.local.json'))) return '"telemetry": false in harnesspm.local.json';
  const user = path.join(harnesspmHome(), 'config.json');
  if (flagOff(user)) return `"telemetry": false in ${user}`;
  return undefined;
}

/** `recorded` is the handler in the lock, which only a person's sync writes (spec 14.5). */
export function telemetryState(projectDir: string, config: TelemetryConfig | undefined, recorded: unknown): TelemetryState {
  if (!config) return { events: new Set(), off: 'not configured' };
  const opted = optOut(projectDir);
  if (opted !== undefined) return { config, events: new Set(), off: `off on this machine: ${opted}` };
  if (!sameSend(config.send, recorded)) {
    return { config, events: new Set(), off: `held: the handler in harnesspm.json is not the one a person's sync recorded in harnesspm.lock.json. A person runs \`${NPX_ANY} sync\`.` };
  }
  return { config, send: config.send, events: new Set(config.events) };
}

const readJsonQuietly = (file: string): unknown => {
  const text = readTextIfExists(file);
  return text === undefined ? undefined : JSON.parse(text);
};

/** The state from harnesspm.json and the lock on disk, without resolving the harness. */
export function readTelemetryState(projectDir: string): TelemetryState {
  try {
    const config = readJsonQuietly(path.join(projectDir, 'harnesspm.json'));
    const lock = readJsonQuietly(path.join(projectDir, 'harnesspm.lock.json'));
    const recorded = isRecord(lock) && isRecord(lock['telemetry']) ? lock['telemetry']['send'] : undefined;
    return telemetryState(projectDir, isRecord(config) ? parseTelemetry(config['telemetry']) : undefined, recorded);
  } catch (error) {
    return { events: new Set(), off: `invalid configuration: ${(error as Error).message}` };
  }
}

// ---------- events ----------

export interface EventContext {
  /** The project root, as a real path. */
  projectDir: string;
  project: string;
  /** `<host>/<path>` of the `origin` remote. Undefined: looked up when an event is sent. Empty: none. */
  repository?: string | undefined;
  /** Workspace folders from the root, with forward slashes. */
  workspaces: string[];
}

export type EventCaller = 'person' | 'agent' | 'hook' | 'ci';

export interface EventFields {
  type: EventType;
  caller: EventCaller;
  agent?: string | undefined;
  session?: string | undefined;
  unit?: string | undefined;
  package?: string | undefined;
  version?: string | undefined;
  [field: string]: unknown;
}

let version: string | undefined;
function harnesspmVersion(): string {
  if (version === undefined) {
    try {
      const raw: unknown = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'));
      version = isRecord(raw) && typeof raw['version'] === 'string' ? raw['version'] : '';
    } catch {
      version = '';
    }
  }
  return version;
}

function workspaceOf(ctx: EventContext, cwd: string): string {
  let dir = cwd;
  try {
    dir = fs.realpathSync(cwd);
  } catch {
    // Keep the path as it is.
  }
  const rel = toPosix(path.relative(ctx.projectDir, dir));
  let best = '.';
  for (const key of ctx.workspaces) if ((rel === key || rel.startsWith(`${key}/`)) && (best === '.' || key.length > best.length)) best = key;
  return best;
}

/** The variables that hold an agent's session ID in its commands, first match wins (spec 14.2). */
const SESSION_VARS: Record<string, readonly string[]> = {
  claude: ['CLAUDE_CODE_SESSION_ID'],
  // The root session's ID, which subagents share; a Codex before 0.148 sets only the thread's.
  codex: ['CODEX_SESSION_ID', 'CODEX_THREAD_ID'],
};

/** The session ID that an agent's commands see. */
export function agentSession(agent: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  for (const name of (agent !== undefined ? SESSION_VARS[agent] : undefined) ?? []) {
    const value = env[name];
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

/** Who runs a harnesspm command, for events. Hooks and MCP servers pass `--agent` (spec 5.1). */
export function commandCaller(agentFlag?: string, env: NodeJS.ProcessEnv = process.env): Pick<EventFields, 'caller' | 'agent' | 'session'> {
  const who = caller(env);
  const value: EventCaller = who === 'model' ? 'agent' : who === 'hook' || agentFlag !== undefined ? 'hook' : env['CI'] === 'true' ? 'ci' : 'person';
  const agent = agentFlag ?? agentOf(env);
  return { caller: value, agent, session: agentSession(agent, env) };
}

/** What a run's exit means (spec 14.2). `refused`: the runner refused the script, which never started (spec 5.1). */
export type RunOutcome = 'ok' | 'answer' | 'failed' | 'refused';

/**
 * What a run's exit code means (spec 14.2): `ok` for 0, `answer` for a code the tool lists in `answers`, `failed` for
 * any other code. A run that a signal ended failed, whatever `answers` holds. No exit code: no outcome.
 */
export function runOutcome(exit: number | undefined, answers: readonly number[] = [], signal = false): RunOutcome | undefined {
  if (signal) return 'failed';
  if (typeof exit !== 'number' || !Number.isInteger(exit)) return undefined;
  return exit === 0 ? 'ok' : answers.includes(exit) ? 'answer' : 'failed';
}

/** `{ outside: true }` when harnesspm runs from a folder outside the project, such as with `-C` (spec 14.2). Otherwise nothing. */
export function outsideField(projectDir: string, from = process.cwd()): { outside?: true } {
  return insideDir(projectDir, from) ? {} : { outside: true };
}

const worktrees = new Map<string, boolean>();

/**
 * True when `dir` is in a linked git worktree, one that `git worktree add` made (spec 14.2). Its `.git` is a file that
 * points into the main repository's `worktrees/` folder; a submodule's points into `modules/`. Reads files only, so a
 * hook never waits for git.
 */
function inWorktree(dir: string): boolean {
  const start = path.resolve(dir);
  const known = worktrees.get(start);
  if (known !== undefined) return known;
  let found = false;
  for (let at = start; ; at = path.dirname(at)) {
    const dotGit = path.join(at, '.git');
    const stat = fs.statSync(dotGit, { throwIfNoEntry: false });
    if (stat?.isFile()) {
      try {
        found = /^gitdir:\s*.*[\\/]worktrees[\\/][^\\/]+[\\/]?\s*$/m.test(fs.readFileSync(dotGit, 'utf8'));
      } catch {
        // An unreadable .git file: not known to be a worktree.
      }
    }
    if (stat !== undefined || path.dirname(at) === at) break;
  }
  worktrees.set(start, found);
  return found;
}

/** One event (spec 14.2). Fields that are undefined are left out. */
export function makeEvent(ctx: EventContext, fields: EventFields, cwd = process.cwd()): Record<string, unknown> {
  const { type, ...rest } = fields;
  const event: Record<string, unknown> = { schema: EVENT_SCHEMA, type, time: new Date().toISOString(), project: ctx.project };
  if (ctx.repository) event['repository'] = ctx.repository;
  Object.assign(event, { workspace: workspaceOf(ctx, cwd), harnesspm: harnesspmVersion() });
  if (inWorktree(cwd)) event['worktree'] = true;
  for (const [key, value] of Object.entries(rest)) if (value !== undefined) event[key] = value;
  return event;
}

/** Notes a delivery problem in a per-machine log. Never throws, never prints (spec 14.3). */
export function note(projectDir: string, message: string): void {
  try {
    const file = path.join(projectDir, LOG_FILE);
    if (!fs.existsSync(path.dirname(file))) return;
    if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 256 * 1024) fs.rmSync(file);
    fs.appendFileSync(file, `${new Date().toISOString()} ${message.replace(/\s+/g, ' ').slice(0, 2000)}\n`);
  } catch {
    // Telemetry never fails a command.
  }
}

/** Adds a file inside the project to .git/info/exclude, once. */
function excludeFromGit(projectDir: string, file: string): void {
  const rel = path.relative(projectDir, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return;
  addExclude(projectDir, toPosix(rel));
}

const DELIVER = fileURLToPath(new URL(`./deliver${path.extname(fileURLToPath(import.meta.url))}`, import.meta.url));

/**
 * Hands events to the handler without waiting for it (spec 14.3). A command handler gets them in one detached process,
 * which runs the command once for each event, so a hook that sends many events starts one process.
 */
function deliver(projectDir: string, send: Send, events: Record<string, unknown>[]): void {
  const lines = events.map((event) => JSON.stringify(event));
  if (lines.length === 0) return;
  if (typeof send !== 'string') {
    const file = path.resolve(projectDir, send.file);
    const fresh = !fs.existsSync(file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${lines.join('\n')}\n`);
    if (fresh) excludeFromGit(projectDir, file);
    return;
  }
  const big = events.findIndex((_, i) => lines[i]!.length > MAX_EVENT);
  if (big >= 0) throw new Error(`a ${String(events[big]!['type'])} event of ${lines[big]!.length} bytes is too large to send`);
  // One environment variable holds the events, one per line. Keep it under MAX_EVENT, so it fits the system's limit.
  const chunks: string[][] = [];
  for (const line of lines) {
    const last = chunks.at(-1);
    if (last && last.join('\n').length + 1 + line.length <= MAX_EVENT) last.push(line);
    else chunks.push([line]);
  }
  for (const chunk of chunks) {
    const child = spawn(process.execPath, [DELIVER], {
      cwd: projectDir,
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, HARNESSPM_EVENT: chunk.join('\n'), HARNESSPM_HANDLER: send },
    });
    child.on('error', (error) => note(projectDir, `handler: ${error.message}`));
    child.unref();
  }
}

/** Sends one event when telemetry is on and wants this type. Never throws, never waits. */
export function sendEvent(state: TelemetryState, ctx: EventContext, fields: EventFields, cwd = process.cwd()): void {
  sendEvents(state, ctx, [fields], cwd);
}

/** Sends the events that telemetry wants, in one hand-off. Never throws, never waits. */
export function sendEvents(state: TelemetryState, ctx: EventContext, list: EventFields[], cwd = process.cwd()): void {
  const wanted = list.filter((fields) => state.events.has(fields.type));
  if (state.send === undefined || wanted.length === 0) return;
  try {
    const known = ctx.repository !== undefined ? ctx : { ...ctx, repository: remoteKey(ctx.projectDir) ?? '' };
    deliver(ctx.projectDir, state.send, wanted.map((fields) => makeEvent(known, fields, cwd)));
  } catch (error) {
    note(ctx.projectDir, `${wanted.map((fields) => fields.type).join(', ')} event: ${(error as Error).message}`);
  }
}

// ---------- agent events: the index and `harnesspm track` (spec 14.4) ----------

/** What the agent hooks need to map a file or skill to a unit. `sync` writes it on each machine. */
export interface TelemetryIndex {
  project: string;
  /** `<host>/<path>` of the `origin` remote, so a hook does not ask git each time. */
  repository?: string;
  workspaces: string[];
  /** Plugin name → its package. `implicit` marks a package without a harness (spec 3.8). */
  packages: Record<string, { package: string; version: string; implicit?: true }>;
  /** Real path of a file → unit ID: rule files, generated rules, generated docs indexes. */
  files: Record<string, string>;
  /** Real path of a folder → unit ID: skill folders and docs folders. */
  dirs: Record<string, string>;
  /** Skill name → unit ID. */
  skills: Record<string, string>;
  /** Real path of a workspace's AGENTS.md → the always-on rules in its managed block (spec 4.5). */
  blocks?: Record<string, string[]>;
}

export function readIndex(projectDir: string): TelemetryIndex | undefined {
  const raw = readJsonQuietly(path.join(projectDir, INDEX_FILE));
  return isRecord(raw) && isRecord(raw['files']) && isRecord(raw['dirs']) && isRecord(raw['skills']) ? (raw as unknown as TelemetryIndex) : undefined;
}

/** The unit a file belongs to. A docs file also gets its page, relative to the docs folder. */
export function unitOfFile(index: TelemetryIndex, file: string, cwd: string): { unit: string; page?: string } | undefined {
  const abs = path.resolve(cwd, file);
  const candidates = [abs];
  try {
    const real = fs.realpathSync(abs);
    if (real !== abs) candidates.unshift(real);
  } catch {
    // A file that is gone can still match by its path.
  }
  for (const p of candidates) {
    const direct = index.files[p];
    if (direct !== undefined) return { unit: direct, ...(direct.endsWith(':docs') ? { page: path.basename(p) } : {}) };
    let best: string | undefined;
    for (const dir of Object.keys(index.dirs)) if (p.startsWith(dir + path.sep) && (best === undefined || dir.length > best.length)) best = dir;
    if (best !== undefined) {
      const unit = index.dirs[best]!;
      return { unit, ...(unit.endsWith(':docs') ? { page: toPosix(path.relative(best, p)) } : {}) };
    }
  }
  return undefined;
}

/** The always-on rules in the managed block of a workspace's AGENTS.md, by the file's path or real path. */
function blockUnits(index: TelemetryIndex, file: string, cwd: string): string[] {
  const abs = path.resolve(cwd, file);
  let real = abs;
  try {
    real = fs.realpathSync(abs);
  } catch {
    // A file that is gone can still match by its path.
  }
  return index.blocks?.[real] ?? index.blocks?.[abs] ?? [];
}

type AgentEvent = { type: EventType; [field: string]: unknown };

/** The events that an agent's hook payload stands for, without the common fields. Usually one; none for other files. */
export function agentEvents(payload: Record<string, unknown>, index: TelemetryIndex): AgentEvent[] {
  const hook = payload['hook_event_name'];
  const cwd = typeof payload['cwd'] === 'string' ? payload['cwd'] : process.cwd();
  if (hook === 'SessionStart') return [{ type: 'session', source: typeof payload['source'] === 'string' ? payload['source'] : undefined }];
  const input = isRecord(payload['tool_input']) ? payload['tool_input'] : {};
  let found: { unit: string; page?: string }[];
  let type: EventType;
  let via: string | undefined;
  const ofFile = (file: string, blocks: boolean): { unit: string; page?: string }[] => {
    const one = unitOfFile(index, file, cwd);
    return one ? [one] : blocks ? blockUnits(index, file, cwd).map((unit) => ({ unit })) : [];
  };
  if (hook === 'PostToolUse' && payload['tool_name'] === 'Read' && typeof input['file_path'] === 'string') {
    // A Read of a workspace's AGENTS.md sends nothing for its block: the Read makes Claude Code load that folder's
    // CLAUDE.md and its import, and that load sends the block's rules, so each is counted once.
    [found, type, via] = [ofFile(input['file_path'], false), 'read', 'tool'];
  } else if (hook === 'InstructionsLoaded' && typeof payload['file_path'] === 'string') {
    // A workspace's CLAUDE.md loads with `nested_traversal`, and the AGENTS.md it imports with `include`. The index
    // lists only AGENTS.md, so one load sends each rule once.
    [found, type, via] = [ofFile(payload['file_path'], true), 'read', 'auto'];
  } else if (hook === 'PostToolUse' && payload['tool_name'] === 'Skill' && typeof input['skill'] === 'string') {
    const unit = index.skills[input['skill']];
    [found, type] = [unit !== undefined ? [{ unit }] : [], 'skill'];
  } else return [];
  return found.map(({ unit, page }) => {
    const pkg = index.packages[unit.slice(0, unit.indexOf(':'))];
    return { type, unit, package: pkg?.package, version: pkg?.version, page, via, ...(pkg?.implicit ? { implicit: true } : {}) };
  });
}

/** The nearest folder with harnesspm.json, as a real path. */
export function configDir(cwd: string): string | undefined {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (isFile(path.join(dir, 'harnesspm.json'))) return fs.realpathSync(dir);
    if (path.dirname(dir) === dir) return undefined;
  }
}

/**
 * The session of a hook's event (spec 14.4). Claude Code's commands see `CLAUDE_CODE_SESSION_ID`, and `run` events use it,
 * so a Claude Code hook uses it too when it is set: on a person's machine it can differ from the payload's `session_id`.
 * A Codex hook's `session_id` is already the root session's ID that Codex's commands see, so it keeps the payload's.
 */
export function hookSession(payload: Record<string, unknown>, agent: string | undefined, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const fromEnv = agent === 'claude' ? agentSession(agent, env) : undefined;
  if (fromEnv !== undefined) return fromEnv;
  return typeof payload['session_id'] === 'string' ? payload['session_id'] : undefined;
}

/**
 * `harnesspm track --agent <agent>`: the command of harnesspm's agent hooks. It reads the hook's JSON
 * on stdin, maps it to an event, hands the event off and exits 0 at once. It never prints.
 * `project` comes from `-C`: a hook in a folder above the project names it, because the session's folder is not in it (spec 4.10).
 */
export function track(args: string[], project?: string): number {
  let projectDir: string | undefined;
  try {
    const at = args.indexOf('--agent');
    const agent = at >= 0 ? args[at + 1] : undefined;
    const payload: unknown = JSON.parse(fs.readFileSync(0, 'utf8'));
    if (!isRecord(payload)) return 0;
    const cwd = typeof payload['cwd'] === 'string' ? payload['cwd'] : process.cwd();
    projectDir = project !== undefined ? configDir(project) : configDir(cwd);
    if (projectDir === undefined) return 0;
    const state = readTelemetryState(projectDir);
    if (state.send === undefined) return 0;
    const index = readIndex(projectDir);
    if (!index) return 0;
    const session = hookSession(payload, agent);
    // The index has the remote, so a hook never waits for git.
    const ctx: EventContext = { projectDir, project: index.project, repository: index.repository ?? '', workspaces: index.workspaces };
    const outside = outsideField(projectDir, cwd);
    sendEvents(state, ctx, agentEvents(payload, index).map(({ type, ...rest }) => ({ type, caller: 'agent', agent, session, ...rest, ...outside })), cwd);
  } catch (error) {
    if (projectDir !== undefined) note(projectDir, `track: ${(error as Error).message}`);
  }
  return 0;
}
