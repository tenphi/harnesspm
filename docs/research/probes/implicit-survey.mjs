#!/usr/bin/env node
// Which packages ship agent material without a harness/ folder (research/implicit-harnesses.md).
//
//   node implicit-survey.mjs <project folder>          every package installed there, in node_modules/.pnpm
//   node implicit-survey.mjs --registry <names file>   the latest version of each package named in the file, one per
//                                                       line, from jsDelivr's file lists: no download, no install
//
// It reads files and file lists only, and prints a JSON summary.
import * as fs from 'node:fs';
import * as path from 'node:path';

const LLMS = /(^|\/)llms(-full)?\.txt$/;
const ROOT_SKILL = /^skills\/[^/]+\/SKILL\.md$/;

/** One package's agent material, from its file list (paths relative to the package root, with `/`). */
function classify(name, version, files) {
  return {
    name,
    version,
    harness: files.includes('harness/plugin.json'),
    llms: files.filter((f) => LLMS.test(f) && f.split('/').length <= 4),
    rootSkills: [...new Set(files.filter((f) => ROOT_SKILL.test(f)).map((f) => f.split('/')[1]))],
    otherSkills: files.filter((f) => /(^|\/)SKILL\.md$/.test(f) && !ROOT_SKILL.test(f) && !f.startsWith('harness/')),
    docs: files.filter((f) => /^docs\/.*\.mdx?$/.test(f)).length,
    distDocs: files.filter((f) => /^dist\/docs\/.*\.mdx?$/.test(f)).length,
    agentsMd: files.includes('AGENTS.md'),
    claudeMd: files.includes('CLAUDE.md'),
  };
}

function filesOf(dir) {
  const files = [];
  const walk = (current, depth) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory() && depth < 8) walk(full, depth + 1);
      else if (entry.isFile()) files.push(path.relative(dir, full).split(path.sep).join('/'));
    }
  };
  walk(dir, 0);
  return files;
}

/** Every package in pnpm's virtual store, once per name and version. */
function installed(projectDir) {
  const store = path.join(projectDir, 'node_modules', '.pnpm');
  const seen = new Map();
  for (const entry of fs.readdirSync(store)) {
    const modules = path.join(store, entry, 'node_modules');
    if (!fs.existsSync(modules)) continue;
    for (const top of fs.readdirSync(modules)) {
      const dirs = top.startsWith('@') ? fs.readdirSync(path.join(modules, top)).map((s) => path.join(modules, top, s)) : [path.join(modules, top)];
      for (const dir of dirs) {
        const real = fs.realpathSync(dir);
        // The package itself, not the dependencies that pnpm links next to it.
        if (!real.includes(`${path.sep}${entry}${path.sep}`)) continue;
        const pkg = JSON.parse(fs.readFileSync(path.join(real, 'package.json'), 'utf8'));
        const key = `${pkg.name}@${pkg.version}`;
        if (!seen.has(key)) seen.set(key, classify(pkg.name, pkg.version, filesOf(real)));
      }
    }
  }
  return [...seen.values()];
}

async function registry(namesFile) {
  const json = async (url) => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = await fetch(url);
      if (res.ok) return res.json();
      if (res.status === 404) return undefined;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
    return undefined;
  };
  const names = fs.readFileSync(namesFile, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  const results = [];
  for (const name of names) {
    const meta = await json(`https://registry.npmjs.org/${name.replace('/', '%2F')}/latest`);
    const listing = meta && (await json(`https://data.jsdelivr.com/v1/packages/npm/${name}@${meta.version}?structure=flat`));
    if (!listing) continue;
    results.push(classify(name, meta.version, listing.files.map((f) => f.name.replace(/^\//, ''))));
  }
  return results;
}

const args = process.argv.slice(2);
const packages = args[0] === '--registry' ? await registry(args[1]) : installed(path.resolve(args[0] ?? '.'));
const id = (p) => `${p.name}@${p.version}`;
const pick = (test, detail) => packages.filter(test).map((p) => (detail ? `${id(p)}: ${detail(p)}` : id(p)));
console.log(JSON.stringify({
  packages: packages.length,
  harness: pick((p) => p.harness),
  llms: pick((p) => p.llms.length > 0, (p) => p.llms.join(', ')),
  rootSkills: pick((p) => p.rootSkills.length > 0, (p) => p.rootSkills.join(', ')),
  otherSkills: pick((p) => p.otherSkills.length > 0, (p) => p.otherSkills.join(', ')),
  docs: pick((p) => p.docs > 0 || p.distDocs > 0, (p) => `${p.docs} in docs/, ${p.distDocs} in dist/docs/`),
  agentsMd: pick((p) => p.agentsMd),
  claudeMd: pick((p) => p.claudeMd),
}, null, 2));
