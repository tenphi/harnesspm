import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { asker, askTrust, canAsk, type TrustQuestion } from '../src/ask.ts';

const terminal = { isTTY: true };
const pipe = { isTTY: false };

test('canAsk: only a person at a terminal, outside agents, CI and cloud sessions', () => {
  assert.equal(canAsk({}, terminal, terminal), true);
  assert.equal(canAsk({}, pipe, terminal), false, 'stdin is a pipe, as in Claude Code and Codex commands');
  assert.equal(canAsk({}, terminal, pipe), false, 'stdout is a pipe');
  assert.equal(canAsk({ CI: 'true' }, terminal, terminal), false);
  assert.equal(canAsk({ CLAUDE_CODE_REMOTE: 'true' }, terminal, terminal), false);
  const agents: NodeJS.ProcessEnv[] = [
    { AI_AGENT: 'claude-code_2-1-345_agent', CLAUDECODE: '1' },
    { AI_AGENT: 'claude-code_2-1-345_harness', CLAUDECODE: '1' },
    { CLAUDECODE: '1' },
    { AI_AGENT: 'v0' },
    { CODEX_CI: '1', CODEX_TOOL_CALL_ID: 'call_1' },
    { CODEX_THREAD_ID: 'thread' },
    { CODEX_SANDBOX: 'seatbelt' },
    { GEMINI_CLI: '1' },
    { CURSOR_AGENT: '1' },
    { CURSOR_EXTENSION_HOST_ROLE: 'agent-exec' },
    { ANTIGRAVITY_AGENT: '1' },
    { AUGMENT_AGENT: '1' },
    { OPENCODE_CLIENT: 'cli' },
  ];
  for (const env of agents) assert.equal(canAsk(env, terminal, terminal), false, JSON.stringify(env));
  // A person's own terminal in Cursor carries other variables: harnesspm asks there.
  assert.equal(canAsk({ CURSOR_EXTENSION_HOST_ROLE: 'user', CURSOR_TRACE_ID: 'trace' }, terminal, terminal), true);
});

const packages: TrustQuestion[] = [
  { name: '@acme/a', version: '1.0.0', summary: '1 script', tools: ['a:lint — Lint · no prompt'] },
  { name: '@acme/b', version: '2.0.0', summary: '1 hook', tools: ['a PostToolUse hook runs b:fmt'] },
  { name: '@acme/c', version: '3.0.0', summary: '1 MCP server', tools: ['MCP server c:docs'] },
];

/** Runs the questions with `typed` as the person's input, and the input left open unless `end`. */
async function answer(typed: string, options: { end?: boolean; seconds?: number; tty?: boolean } = {}): Promise<{ result: Awaited<ReturnType<typeof askTrust>>; lines: string[] }> {
  const input = new PassThrough();
  const output = Object.assign(new PassThrough(), options.tty ? { isTTY: true, columns: 80 } : {});
  output.resume();
  const lines: string[] = [];
  const pending = askTrust(packages, (line) => lines.push(line), asker(input, output, options.seconds ?? 5));
  input.write(typed);
  if (options.end) input.end();
  return { result: await pending, lines };
}

test('askTrust: y trusts, p pins, Enter and n skip, and anything else asks again', async () => {
  const { result, lines } = await answer('y\nmaybe\nconstructor\nP\n\n');
  assert.deepEqual(result, { '@acme/a': true, '@acme/b': 'pin' });
  assert.equal(lines[0], '⏳ 3 packages have tools that stay off until you trust them.');
  assert.ok(lines.includes('@acme/b 2.0.0: 1 hook'));
  assert.ok(lines.includes('  a PostToolUse hook runs b:fmt'));
  assert.equal(lines.filter((line) => line === '  Answer y, p or n.').length, 2);
});

test('askTrust: without an answer in time, it stops asking and keeps the answers it has', async () => {
  const started = Date.now();
  const { result, lines } = await answer('y\n', { seconds: 0.2 });
  assert.deepEqual(result, { '@acme/a': true });
  assert.ok(lines.includes('No answer in 0.2 seconds, so harnesspm stopped asking. The packages left stay off.'));
  assert.ok(Date.now() - started < 3000);
});

test('askTrust: when the input ends, it stops asking', async () => {
  const { result, lines } = await answer('p\n', { end: true });
  assert.deepEqual(result, { '@acme/a': 'pin' });
  assert.ok(lines.includes('The input ended, so harnesspm stopped asking. The packages left stay off.'));
});

test('askTrust: Ctrl+C at a terminal stops harnesspm, and nothing is trusted', async () => {
  const { result } = await answer('y\n\x03', { tty: true });
  assert.equal(result, 'stopped');
});
