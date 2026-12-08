#!/bin/bash
# harnesspm hook probe: three Claude Code behaviors that spec 5.2 and 14.4 rely on.
#   A. Whether a handler's `if` reads braces, such as `Read(*.{ts,tsx})`.
#   B. Whether `if` matches a file by the path the tool names or by its real path, when a link is on the way:
#      B1, a project opened through a link; B2, a folder linked into the project.
#   C. Which session ID hooks and the model's commands see: the hook input's `session_id`, and
#      `CLAUDE_CODE_SESSION_ID` in each environment, also when the starting shell already has one, and on resume.
# Usage: bash docs/research/probes/claude-hooks-probe.sh [folder]. Needs an authenticated `claude` CLI and node.
# Each run is a short headless `claude -p` on Haiku with a clean environment, so the probe's own session
# variables never reach it. It prints each log for a person to read.
set -eu
P="$(cd "${1:-$(mktemp -d)}" && pwd -P)"
run() { # run <folder> <extra env> <claude args…>
  local dir="$1" extra="$2"; shift 2
  (cd "$dir" && env -i HOME="$HOME" PATH="$PATH" PWD="$PWD" \
    ${ANTHROPIC_BASE_URL:+ANTHROPIC_BASE_URL="$ANTHROPIC_BASE_URL"} ${ANTHROPIC_API_KEY:+ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY"} \
    ${CLAUDE_CODE_OAUTH_TOKEN:+CLAUDE_CODE_OAUTH_TOKEN="$CLAUDE_CODE_OAUTH_TOKEN"} $extra \
    claude -p --model haiku --max-turns 6 --setting-sources project,local --output-format json "$@" | node -e 'let s="";process.stdin.on("data",(d)=>(s+=d)).on("end",()=>console.log(JSON.parse(s).session_id))')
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

echo "== A. braces in if"
A="$P/a" && mkdir -p "$A" && (cd "$A" && git init -q && printf 'export {};\n' > a.ts && printf 'export {};\n' > b.tsx && printf '# c\n' > c.md)
settings "$A" "{ \"hooks\": { \"PostToolUse\": [ { \"matcher\": \"Read\", \"hooks\": [ $(hook brace "$P/a.log" 'Read(*.{ts,tsx})'), $(hook ts "$P/a.log" 'Read(*.ts)'), $(hook tsx "$P/a.log" 'Read(*.tsx)'), $(hook any "$P/a.log") ] } ] } }"
run "$A" '' 'Use the Read tool on a.ts, then on b.tsx, then on c.md. Then reply with the word done.' > /dev/null
cat "$P/a.log"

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

echo "== C. session IDs: C1 clean, C2 with CLAUDE_CODE_SESSION_ID=stale-parent in the starting shell, C3 --resume of C1, C4 --continue"
C="$P/c" && mkdir -p "$C" && (cd "$C" && git init -q)
settings "$C" "{ \"hooks\": { \"SessionStart\": [ { \"hooks\": [ $(hook start "$P/c.log") ] } ], \"PostToolUse\": [ { \"matcher\": \"Bash\", \"hooks\": [ $(hook post "$P/c.log") ] } ] } }"
ask='Run this shell command with the Bash tool: echo "command env=$CLAUDE_CODE_SESSION_ID" >> ../c.log. Then reply with the word done.'
echo "--- C1" >> "$P/c.log"; first=$(run "$C" '' "$ask" --allowedTools Bash); echo "C1 session $first" >> "$P/c.log"
echo "--- C2" >> "$P/c.log"; echo "C2 session $(run "$C" 'CLAUDE_CODE_SESSION_ID=stale-parent' "$ask" --allowedTools Bash)" >> "$P/c.log"
echo "--- C3" >> "$P/c.log"; echo "C3 session $(run "$C" '' "$ask" --allowedTools Bash --resume "$first")" >> "$P/c.log"
echo "--- C4" >> "$P/c.log"; echo "C4 session $(run "$C" '' "$ask" --allowedTools Bash --continue)" >> "$P/c.log"
cat "$P/c.log"
claude --version
