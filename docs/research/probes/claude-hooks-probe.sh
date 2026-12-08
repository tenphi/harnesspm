#!/bin/bash
# harnesspm hook probe: Claude Code behaviors that spec 4.10, 5.2, 7.7 and 14.4 rely on.
#   A. Whether a handler's `if` reads braces, such as `Read(*.{ts,tsx})`.
#   B. Whether `if` matches a file by the path the tool names or by its real path, when a link is on the way:
#      B1, a project opened through a link; B2, a folder linked into the project.
#   C. Which session ID hooks and the model's commands see: the hook input's `session_id`, and
#      `CLAUDE_CODE_SESSION_ID` in each environment, also when the starting shell already has one, and on resume.
#   D. What a Claude Code that predates `if` does with it, and with handlers that share one command, as harnesspm
#      writes them. Run it with CLAUDE="node <folder>/node_modules/@anthropic-ai/claude-code/cli.js" PARTS=D after
#      `npm i @anthropic-ai/claude-code@2.1.84` in that folder.
#   E. Whether a hook that a command writes into `.claude/settings.local.json` runs in the same session:
#      E1, the file exists; E2, it is new; E3, `.claude/` is new; E4, E3 with stream-JSON input, as the SDK sends.
#   F. Whether a rewritten `CLAUDE.local.md` reaches the session: F1, the start folder's; F2, a nested repository's,
#      loaded at the first Read there; F3, F1 resumed. The session's transcript shows what reached the context.
# Usage: [CLAUDE=<command>] [PARTS="A B C D E F"] bash docs/research/probes/claude-hooks-probe.sh [folder]
# Needs an authenticated `claude` CLI and node. Each run is a short headless `claude -p` on Haiku with a clean
# environment, so the probe's own session variables never reach it. It prints each log for a person to read.
# Run it outside a Claude Code session's scratchpad: Claude Code loads no CLAUDE.md file there.
set -eu
P="$(cd "${1:-$(mktemp -d)}" && pwd -P)"
CLAUDE="${CLAUDE:-claude}"
PARTS=" ${PARTS:-A B C E F} "
part() { [[ "$PARTS" == *" $1 "* ]]; }

# clean <folder> <extra env> <command…>: runs the command in the folder with only what Claude Code needs to sign in.
clean() {
  local dir="$1" extra="$2"; shift 2
  (cd "$dir" && env -i HOME="$HOME" PATH="$PATH" PWD="$PWD" \
    ${ANTHROPIC_BASE_URL:+ANTHROPIC_BASE_URL="$ANTHROPIC_BASE_URL"} ${ANTHROPIC_API_KEY:+ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY"} \
    ${CLAUDE_CODE_OAUTH_TOKEN:+CLAUDE_CODE_OAUTH_TOKEN="$CLAUDE_CODE_OAUTH_TOKEN"} ${HTTPS_PROXY:+HTTPS_PROXY="$HTTPS_PROXY"} \
    ${NODE_EXTRA_CA_CERTS:+NODE_EXTRA_CA_CERTS="$NODE_EXTRA_CA_CERTS"} $extra "$@")
}
# run <folder> <extra env> <claude args…>: a headless run. Prints its session ID.
run() {
  local dir="$1" extra="$2"; shift 2
  clean "$dir" "$extra" $CLAUDE -p --model haiku --max-turns 10 --setting-sources project,local --output-format json "$@" < /dev/null \
    | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>console.log(JSON.parse(s).session_id))'
}

# A hook that logs its tag, the environment's CLAUDE_CODE_SESSION_ID, and the input's session_id and file path.
cat > "$P/log.mjs" <<'EOF'
import fs from 'node:fs';
let s = '';
process.stdin.on('data', (d) => (s += d)).on('end', () => {
  const j = JSON.parse(s || '{}');
  const line = [process.argv[2], `env=${process.env.CLAUDE_CODE_SESSION_ID ?? '-'}`, `input=${j.session_id ?? '-'}`, j.source ?? '', j.tool_input?.file_path ?? j.tool_input?.command ?? ''];
  fs.appendFileSync(process.argv[3], `${line.join(' ').trim()}\n`);
});
EOF
hook() { printf '{ "type": "command", %s"command": "node %s/log.mjs %s %s" }' "${3:+\"if\": \"$3\", }" "$P" "$1" "$2"; }
settings() { mkdir -p "$1/.claude" && printf '%s\n' "$2" > "$1/.claude/settings.json"; }

if part A; then
  echo "== A. braces in if"
  A="$P/a" && mkdir -p "$A" && (cd "$A" && git init -q && printf 'export {};\n' > a.ts && printf 'export {};\n' > b.tsx && printf '# c\n' > c.md)
  settings "$A" "{ \"hooks\": { \"PostToolUse\": [ { \"matcher\": \"Read\", \"hooks\": [ $(hook brace "$P/a.log" 'Read(*.{ts,tsx})'), $(hook ts "$P/a.log" 'Read(*.ts)'), $(hook tsx "$P/a.log" 'Read(*.tsx)'), $(hook any "$P/a.log") ] } ] } }"
  run "$A" '' 'Use the Read tool on a.ts, then on b.tsx, then on c.md. Then reply with the word done.' > /dev/null
  cat "$P/a.log"
fi

if part B; then
  echo "== B1. a project opened through a link"
  R="$P/b1-real" && L="$P/b1-link" && mkdir -p "$R" && ln -sfn "$R" "$L" && (cd "$R" && git init -q && printf '# x\n' > x.md)
  settings "$R" "{ \"hooks\": { \"PostToolUse\": [ { \"matcher\": \"Read\", \"hooks\": [ $(hook real "$P/b1.log" "Read(/$R/**)"), $(hook link "$P/b1.log" "Read(/$L/**)"), $(hook any "$P/b1.log") ] } ] } }"
  run "$L" '' "Use the Read tool on x.md, then on $L/x.md. Then reply with the word done." > /dev/null
  cat "$P/b1.log"

  echo "== B2. a folder linked into the project"
  O="$P/b2-outside" && J="$P/b2-project" && mkdir -p "$O" "$J" && printf '# doc\n' > "$O/doc.md" && ln -sfn "$O" "$J/linked" && (cd "$J" && git init -q)
  settings "$J" "{ \"hooks\": { \"PostToolUse\": [ { \"matcher\": \"Read\", \"hooks\": [ $(hook real "$P/b2.log" "Read(/$O/**)"), $(hook link "$P/b2.log" "Read(/$J/linked/**)"), $(hook relative "$P/b2.log" 'Read(linked/**)'), $(hook any "$P/b2.log") ] } ] } }"
  run "$J" '' 'Use the Read tool on linked/doc.md. Then reply with the word done.' --add-dir "$O" > /dev/null
  cat "$P/b2.log"
fi

if part C; then
  echo "== C. session IDs: C1 clean, C2 with CLAUDE_CODE_SESSION_ID=stale-parent in the starting shell, C3 --resume of C1, C4 --continue"
  C="$P/c" && mkdir -p "$C" && (cd "$C" && git init -q)
  settings "$C" "{ \"hooks\": { \"SessionStart\": [ { \"hooks\": [ $(hook start "$P/c.log") ] } ], \"PostToolUse\": [ { \"matcher\": \"Bash\", \"hooks\": [ $(hook post "$P/c.log") ] } ] } }"
  ask='Run this shell command with the Bash tool: echo "command env=$CLAUDE_CODE_SESSION_ID" >> ../c.log. Then reply with the word done.'
  echo "--- C1" >> "$P/c.log"; first=$(run "$C" '' "$ask" --allowedTools Bash); echo "C1 session $first" >> "$P/c.log"
  echo "--- C2" >> "$P/c.log"; echo "C2 session $(run "$C" 'CLAUDE_CODE_SESSION_ID=stale-parent' "$ask" --allowedTools Bash)" >> "$P/c.log"
  echo "--- C3" >> "$P/c.log"; echo "C3 session $(run "$C" '' "$ask" --allowedTools Bash --resume "$first")" >> "$P/c.log"
  echo "--- C4" >> "$P/c.log"; echo "C4 session $(run "$C" '' "$ask" --allowedTools Bash --continue)" >> "$P/c.log"
  cat "$P/c.log"
fi

if part D; then
  echo "== D. if, and handlers that share one command: which run for each Read, and whether the allow rule applies"
  D="$P/d" && mkdir -p "$D" && (cd "$D" && git init -q && printf 'export {};\n' > a.ts && printf '# c\n' > c.md && printf 'x\n' > d.txt)
  settings "$D" "{ \"permissions\": { \"allow\": [ \"Bash(echo probe:*)\" ] }, \"hooks\": { \"PostToolUse\": [ { \"matcher\": \"Read|Grep\", \"hooks\": [ $(hook shared "$P/d.log" 'Read(*.ts)'), $(hook shared "$P/d.log" 'Read(*.md)'), $(hook shared "$P/d.log" 'Grep(*.ts)') ] }, { \"matcher\": \"Bash\", \"hooks\": [ $(hook bash "$P/d.log") ] } ] } }"
  run "$D" '' 'Use the Read tool on a.ts, then on c.md, then on d.txt. Then run this shell command with the Bash tool: echo probe ok. Then reply with the word done.' > /dev/null
  cat "$P/d.log"
fi

if part E; then
  echo "== E. a hook written into .claude/settings.local.json during the session: \"added\" lines after step 2 mean it ran"
  # add-hook.mjs <settings file> <log>: adds a PostToolUse hook on Read tagged "added", as a sync would.
  cat > "$P/add-hook.mjs" <<'EOF'
import fs from 'node:fs';
import path from 'node:path';
const [file, log] = process.argv.slice(2);
let data = {};
try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
data.hooks ??= {};
(data.hooks.PostToolUse ??= []).push({ matcher: 'Read', hooks: [{ type: 'command', command: `node ${path.dirname(new URL(import.meta.url).pathname)}/log.mjs added ${log}` }] });
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(data, null, 2));
EOF
  steps() { echo "Do these steps in order, one tool call each. 1. Use the Read tool on one.md. 2. Run this shell command with the Bash tool: node $P/add-hook.mjs .claude/settings.local.json $P/$1.log && sleep 3. 3. Use the Read tool on two.md. 4. Run this shell command with the Bash tool: sleep 3. 5. Use the Read tool on three.md. Then reply with the word done."; }
  for v in e1 e2 e3 e4; do
    E="$P/$v" && mkdir -p "$E" && (cd "$E" && git init -q && for f in one two three; do printf '# %s\n' "$f" > "$f.md"; done)
    if [ "$v" = e1 ] || [ "$v" = e2 ]; then settings "$E" "{ \"hooks\": { \"PostToolUse\": [ { \"matcher\": \"Read\", \"hooks\": [ $(hook start "$P/$v.log") ] } ] } }"; fi
    if [ "$v" = e1 ]; then printf '{ "permissions": { "allow": [] } }\n' > "$E/.claude/settings.local.json"; fi
    if [ "$v" = e4 ]; then
      node -e 'console.log(JSON.stringify({ type: "user", message: { role: "user", content: process.argv[1] } }))' "$(steps "$v")" > "$P/e4.jsonl"
      clean "$E" '' $CLAUDE -p --model haiku --max-turns 10 --setting-sources project,local --allowedTools Bash --input-format stream-json --output-format stream-json --verbose < "$P/e4.jsonl" > /dev/null
    else
      run "$E" '' "$(steps "$v")" --allowedTools Bash > /dev/null
    fi
    echo "--- ${v^^}"; cat "$P/$v.log" 2>/dev/null || echo "(no hook ran)"
  done
fi

if part F; then
  echo "== F. a rewritten CLAUDE.local.md: the transcript entries that carry its new text"
  cat > "$P/rewrite.mjs" <<'EOF'
import fs from 'node:fs';
fs.writeFileSync(process.argv[2], '# Local notes\n\nThe code word is BRAVO.\n');
EOF
  seen() {
    node -e 'const fs = require("fs"), path = require("path"), root = path.join(process.env.HOME, ".claude/projects");
      for (const dir of fs.readdirSync(root)) {
        const file = path.join(root, dir, `${process.argv[1]}.jsonl`);
        if (!fs.existsSync(file)) continue;
        const hits = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.type !== "assistant" && JSON.stringify(l).includes("BRAVO"));
        console.log(hits.length === 0 ? "  none: the new text never reached the context" : hits.map((l) => `  ${l.type} ${l.attachment?.type ?? ""}`).join("\n"));
      }' "$1"
  }
  F="$P/f1" && mkdir -p "$F" && (cd "$F" && git init -q && printf '# Local notes\n\nThe code word is ALPHA.\n' > CLAUDE.local.md && printf '# Notes\n' > notes.md)
  f1=$(run "$F" '' "Do these steps in order, one tool call each, and never open CLAUDE.local.md with any tool. 1. Run this shell command with the Bash tool: node $P/rewrite.mjs CLAUDE.local.md. 2. Use the Read tool on notes.md. Then reply with the word done." --allowedTools Bash)
  echo "--- F1 the start folder's"; seen "$f1"
  F="$P/f2" && mkdir -p "$F/sub" && (cd "$F/sub" && git init -q && printf '# Local notes\n\nThe code word is ALPHA.\n' > CLAUDE.local.md && printf '# One\n' > one.md && printf '# Two\n' > two.md)
  f2=$(run "$F" '' "Do these steps in order, one tool call each, and never open any CLAUDE.local.md with any tool. 1. Use the Read tool on sub/one.md. 2. Run this shell command with the Bash tool: node $P/rewrite.mjs sub/CLAUDE.local.md. 3. Use the Read tool on sub/two.md. Then reply with the word done." --allowedTools Bash)
  echo "--- F2 a nested repository's"; seen "$f2"
  run "$P/f1" '' 'Without using any tool, reply with the word done.' --resume "$f1" > /dev/null
  echo "--- F3 the start folder's, resumed"; seen "$f1"
fi
$CLAUDE --version
