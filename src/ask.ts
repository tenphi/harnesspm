// Questions to a person at a terminal (spec 6.2, rule 5). harnesspm asks only where nobody but a person can answer, and
// never waits long: an agent that runs it in a terminal of its own goes on without an answer.
import * as readline from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import type { TrustValue } from './config.ts';
import { agentShell, inCloudSession } from './util.ts';

/** How long one question waits. Without an answer, harnesspm stops asking and goes on (spec 6.2, rule 5). */
export const ANSWER_SECONDS = 60;

interface Terminal {
  isTTY?: boolean;
}

/**
 * True when harnesspm may ask: input and output are a terminal, and no agent, CI or cloud session runs the command. Agents
 * run commands without a terminal or mark them, and a cloud session gives the person no terminal (spec 9).
 */
export function canAsk(env: NodeJS.ProcessEnv = process.env, input: Terminal = process.stdin, output: Terminal = process.stdout): boolean {
  return input.isTTY === true && output.isTTY === true && env['CI'] !== 'true' && !inCloudSession(env) && !agentShell(env);
}

/** An answer, or why there is none: the time ran out, the input ended (Ctrl+D), or the person stopped harnesspm (Ctrl+C). */
export type Answer = { kind: 'answer'; text: string } | { kind: 'timeout' } | { kind: 'closed' } | { kind: 'stopped' };

export interface Asker {
  /** How long each question waits. */
  readonly seconds: number;
  ask(question: string): Promise<Answer>;
  close(): void;
}

export function asker(input: Readable, output: Writable, seconds = ANSWER_SECONDS): Asker {
  const rl = readline.createInterface({ input, output });
  // Lines typed or pasted ahead of a question wait here for it.
  const typed: string[] = [];
  let ended: Answer | undefined;
  let settle: ((answer: Answer) => void) | undefined;
  const finish = (answer: Answer): void => {
    const done = settle;
    settle = undefined;
    done?.(answer);
  };
  rl.on('line', (text) => {
    if (settle !== undefined) finish({ kind: 'answer', text });
    else typed.push(text);
  });
  rl.on('close', () => {
    ended ??= { kind: 'closed' };
    finish(ended);
  });
  // At a terminal, readline reads Ctrl+C as a key. Without this listener it would only pause the input.
  rl.on('SIGINT', () => {
    ended = { kind: 'stopped' };
    output.write('\n');
    rl.close();
  });
  return {
    seconds,
    ask(question) {
      const ahead = typed.shift();
      if (ahead !== undefined && ended?.kind !== 'stopped') {
        output.write(`${question}${ahead}\n`);
        return Promise.resolve({ kind: 'answer', text: ahead });
      }
      if (ended !== undefined) return Promise.resolve(ended);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          output.write('\n');
          finish({ kind: 'timeout' });
        }, seconds * 1000);
        settle = (answer) => {
          clearTimeout(timer);
          resolve(answer);
        };
        rl.setPrompt(question);
        rl.prompt();
      });
    },
    close() {
      rl.close();
    },
  };
}

/** A package whose tools wait for trust, as `approve` shows it: what it ships, and one line per tool. */
export interface TrustQuestion {
  name: string;
  version: string;
  summary: string;
  tools: string[];
}

/** The answers to "Trust <package>?". Enter, like `n`, skips it: trust always takes a key of its own. */
const TRUST_ANSWERS = new Map<string, TrustValue | null>([['y', true], ['yes', true], ['p', 'pin'], ['pin', 'pin'], ['', null], ['n', null], ['no', null]]);

/**
 * Asks about each package whose tools wait for trust (spec 6.2). Returns the packages to trust, or `stopped` after Ctrl+C,
 * which changes nothing. Without an answer in time, or when the input ends, it stops asking: the packages left stay off.
 */
export async function askTrust(packages: TrustQuestion[], log: (line: string) => void, questions: Asker): Promise<Record<string, TrustValue> | 'stopped'> {
  const chosen: Record<string, TrustValue> = {};
  const one = packages.length === 1;
  log(`⏳ ${one ? '1 package has' : `${packages.length} packages have`} tools that stay off until you trust ${one ? 'it' : 'them'}.`);
  log('   y: trust it, also in later versions · p: trust this version only (pin) · Enter: skip');
  try {
    for (const pkg of packages) {
      log('');
      log(`${pkg.name} ${pkg.version}: ${pkg.summary}`);
      for (const tool of pkg.tools) log(`  ${tool}`);
      for (;;) {
        const answer = await questions.ask(`Trust ${pkg.name}? [y/p/N] `);
        if (answer.kind === 'stopped') return 'stopped';
        if (answer.kind !== 'answer') {
          const why = answer.kind === 'timeout' ? `No answer in ${questions.seconds} seconds` : 'The input ended';
          log(`${why}, so harnesspm stopped asking. The packages left stay off.`);
          return chosen;
        }
        const value = TRUST_ANSWERS.get(answer.text.trim().toLowerCase());
        if (value === undefined) {
          log('  Answer y, p or n.');
          continue;
        }
        if (value !== null) chosen[pkg.name] = value;
        break;
      }
    }
    return chosen;
  } finally {
    questions.close();
  }
}
