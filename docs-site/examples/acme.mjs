/**
 * Writes the example project that the site's examples come from: an app on
 * `@acme/ui`, a design system that passes on the harness of `@acme/colors`
 * and `@acme/styles`. The packages are made up, so the examples name no real
 * library, and the output is still real: run harnesspm in the app.
 *
 *   node docs-site/examples/acme.mjs <new folder>
 *   cd <new folder>/app
 *   export HOME=<new folder>/home          # keeps your own ~/.claude and ~/.codex untouched
 *   export PATH=<new folder>/bin:$PATH     # a stand-in npm, which installs harnesspm from this repository
 *   node <this repository>/src/cli.ts
 *   node <this repository>/src/cli.ts init
 *
 * The app does not list harnesspm, so `init` installs it, as in a real project. The packages are made up, so `npm` is a
 * stand-in: `npm i -D @harnesspm/cli@…` writes harnesspm as an install does, from this repository's files, and
 * `npm pack <name>@<version>` downloads a version of a made-up package from the folder's `registry/`. Any other command
 * fails. test/examples.test.ts runs these commands and compares the output with the site's.
 *
 * Run the commands in your own terminal: when an agent's model runs them,
 * new hooks and allow rules stay pending, and the output says so.
 *
 * `--upgrade` is the upgrade example. It commits the app on `main`, pushes it to a stand-in `origin`, starts the branch
 * `upgrade-acme-ui`, as a pull request would, and installs `@acme/ui` 4.3.0 with a changed `tokens` script. The
 * example trusts `@acme/ui` first, as the setup guide does:
 *
 *   # after `init`, in the app: add "trust": { "@acme/ui": true } to harnesspm.json
 *   node <this repository>/src/cli.ts sync
 *   node <this repository>/docs-site/examples/acme.mjs <the same folder> --upgrade
 *   node <this repository>/src/cli.ts sync
 *   node <this repository>/src/cli.ts diff
 */
import { spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const upgrade = args.includes('--upgrade');
const target = args.find((arg) => !arg.startsWith('--'));
if (target === undefined) {
  console.error('Usage: node docs-site/examples/acme.mjs <new folder> [--upgrade]');
  process.exit(1);
}

const root = path.resolve(target);
const app = path.join(root, 'app');
const repository = fileURLToPath(new URL('../..', import.meta.url));
const SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

function write(base, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(base, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

function git(...args) {
  const done = spawnSync('git', ['-c', 'user.name=Acme', '-c', 'user.email=dev@acme.example', '-c', 'commit.gpgsign=false', ...args], { cwd: app, encoding: 'utf8' });
  if (done.status !== 0) throw new Error(`git ${args.join(' ')}: ${done.stderr}`);
}

/** The app's package-lock.json, as an install writes it: each package's version and the integrity of its tarball. */
const lockFile = path.join(app, 'package-lock.json');
const readLockFile = () => (fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, 'utf8')) : { name: 'app', version: '1.0.0', lockfileVersion: 3, requires: true, packages: {} });

/**
 * An installed package: package.json, harness/plugin.json and its other files. Its tarball goes into `registry/`, where
 * the stand-in npm downloads it from, and package-lock.json records its integrity.
 */
function install(name, version, plugin, extension, files) {
  const dir = path.join(app, 'node_modules', name);
  fs.rmSync(dir, { recursive: true, force: true });
  write(dir, {
    'package.json': json({ name, version, repository: `https://github.com/acme/${name.split('/')[1]}` }),
    'harness/plugin.json': json({ $schema: SCHEMA, name: plugin, extensions: { 'dev.harnesspm': extension } }),
    ...files,
  });
  const tarball = path.join(root, 'registry', name, '-', `${name.split('/')[1]}-${version}.tgz`);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'acme-pack-'));
  try {
    fs.cpSync(dir, path.join(staging, 'package'), { recursive: true });
    fs.mkdirSync(path.dirname(tarball), { recursive: true });
    const tar = spawnSync('tar', ['-czf', tarball, '-C', staging, 'package'], { encoding: 'utf8' });
    if (tar.status !== 0) throw new Error(`tar: ${tar.stderr}`);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  const lock = readLockFile();
  lock.packages[`node_modules/${name}`] = { version, integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(tarball)).digest('base64')}` };
  fs.writeFileSync(lockFile, json(lock));
}

const skill = (name, description, body) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;
const page = (title, description, body) => `---\ndescription: ${description}\n---\n\n# ${title}\n\n${body}\n`;

const ui = {
  extension: {
    extends: ['@acme/colors', '@acme/styles'],
    patch: { 'acme-colors:rules/usage': './dev.harnesspm/patches/acme-colors-usage.patch.md' },
    docs: '../docs',
    scripts: {
      tokens: { file: './dev.harnesspm/scripts/tokens.mjs', description: 'Find a color token by a part of its name, with its light and dark values', usage: '<part of a token name>', allow: true },
    },
  },
  files: {
    'harness/dev.harnesspm/rules/usage.md': [
      '# Acme UI',
      '',
      '## Components',
      '',
      '- Use an Acme UI component before you write your own. The docs index lists every component.',
      '',
      '## Colors',
      '',
      '- Colors are Acme UI tokens, written `#name`, such as `#surface` or `#danger-text`. Never paste raw `#rrggbb`, `rgb()` or `hsl()` values.',
      '- To find a token, run `acme-ui:tokens <part of its name>`. Put a text token on the surface it was made for.',
      '',
    ].join('\n'),
    'harness/dev.harnesspm/patches/acme-colors-usage.patch.md': [
      '## Where colors come from',
      '',
      '- In an app on Acme UI, colors are Acme UI tokens: follow the Acme UI rule.',
      '- Do not define a theme of your own. Acme UI ships one.',
      '',
    ].join('\n'),
    'harness/dev.harnesspm/scripts/tokens.mjs': [
      "const tokens = { '#surface': ['#ffffff', '#16181d'], '#surface-text': ['#1f2329', '#e6e8eb'], '#danger-text': ['#b3261e', '#ff8a80'] };",
      "const part = process.argv[2] ?? '';",
      'for (const [name, [light, dark]] of Object.entries(tokens)) {',
      '  if (name.includes(part)) console.log(`${name}  light ${light}  dark ${dark}`);',
      '}',
      '',
    ].join('\n'),
    'harness/skills/acme-ui-review/SKILL.md': skill(
      'acme-ui-review',
      "Reviews a UI change against Acme UI's rules. Use when asked to review a component, a page or a UI pull request.",
      '1. Read the changed files.\n2. Check each against the Acme UI rule and the component docs.\n3. Report every problem with its file and line.',
    ),
    'docs/button.md': page('Button', 'The Button component, its types, sizes and states', 'A button starts an action.'),
    'docs/tokens.md': page('Tokens', 'Every color token and the surface it belongs to', 'A text token belongs to one surface.'),
  },
};

function installPackages() {
  install('@acme/colors', '2.1.0', 'acme-colors', {
    docs: '../docs',
    scripts: {
      contrast: { file: './dev.harnesspm/scripts/contrast.mjs', description: 'Measure the WCAG contrast of a text color on a background', usage: '<text color> <background color>, each as #rrggbb', allow: true },
    },
  }, {
    'harness/dev.harnesspm/rules/usage.md': [
      '# Acme Colors',
      '',
      '## Where colors come from',
      '',
      '- Define every color once, in the theme file. Components use its tokens.',
      '- Never write dark or high-contrast values by hand. They are derived from the light theme.',
      '',
      '## Contrast',
      '',
      '- Body text needs a contrast ratio of at least 4.5 against its background.',
      '',
    ].join('\n'),
    'harness/dev.harnesspm/scripts/contrast.mjs': [
      'const luminance = (hex) => {',
      '  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));',
      '  return 0.2126 * r + 0.7152 * g + 0.0722 * b;',
      '};',
      'const [text, background] = process.argv.slice(2).map(luminance);',
      'console.log(((Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05)).toFixed(2));',
      '',
    ].join('\n'),
    'harness/skills/acme-colors-theme/SKILL.md': skill(
      'acme-colors-theme',
      'Creates or changes a color theme. Use when asked for a theme, a palette or brand colors.',
      '1. Ask for the brand color.\n2. Write the light theme.\n3. Check every text pair with the `acme-colors:contrast` script.',
    ),
    'docs/themes.md': page('Themes', 'How to define a theme and its tokens', 'A theme is one file.'),
    'docs/contrast.md': page('Contrast', 'The contrast floors and how to measure a pair', 'Body text needs 4.5.'),
  });

  install('@acme/styles', '3.4.1', 'acme-styles', {
    docs: '../docs',
    scripts: {
      check: { file: './dev.harnesspm/scripts/check.mjs', description: 'Check the styles in a file', allow: true },
    },
  }, {
    'harness/dev.harnesspm/rules/usage.md': [
      '# Acme Styles',
      '',
      '## Tokens',
      '',
      '- Never put dynamic values into styles. Use tokens.',
      '',
      '## States',
      '',
      '- Put every state of an element in one style map, default first.',
      '',
    ].join('\n'),
    'harness/dev.harnesspm/rules/components.md': '---\ndescription: How to style a component\npaths: ["**/*.tsx"]\n---\n\n# Styling a component\n\n- One style map per element.\n',
    'harness/dev.harnesspm/scripts/check.mjs': "// A real package lints the file here.\nconsole.log('styles: ok');\n",
    'harness/dev.harnesspm/hooks.json': json({ hooks: { PostToolUse: [{ id: 'check-edit', matcher: { claude: 'Edit|Write' }, run: 'check', timeout: 30 }] } }),
    'docs/styles.md': page('Styles', 'Style maps, tokens and states', 'A style map holds every state.'),
  });

  install('@acme/ui', '4.2.0', 'acme-ui', ui.extension, ui.files);
}

/**
 * The stand-in npm: `npm i -D @harnesspm/cli@<range>` puts harnesspm into the app as an install does, with the files the
 * npm package ships, and `npm pack <name>@<version> … --pack-destination <folder>` copies a tarball from `registry/`.
 * `process.getBuiltinModule` works in CommonJS and in ES modules alike.
 */
function standInNpm() {
  const own = JSON.parse(fs.readFileSync(path.join(repository, 'package.json'), 'utf8'));
  return `#!/usr/bin/env node
const fs = process.getBuiltinModule('node:fs');
const path = process.getBuiltinModule('node:path');
const [command, flag, spec = ''] = process.argv.slice(2);
if (command === 'pack') {
  const [, name, version] = /^(@[^/]+\\/[^@]+)@(.+)$/.exec(flag) ?? [];
  const to = process.argv[process.argv.indexOf('--pack-destination') + 1];
  const file = name === undefined ? '' : path.join(${JSON.stringify(root)}, 'registry', name, '-', \`\${name.split('/')[1]}-\${version}.tgz\`);
  if (!fs.existsSync(file) || to === undefined) {
    console.error(\`npm error 404 \${flag} is not in the example's registry.\`);
    process.exit(1);
  }
  const packed = \`\${name.slice(1).replace('/', '-')}-\${version}.tgz\`;
  fs.copyFileSync(file, path.join(to, packed));
  console.log(packed);
  process.exit(0);
}
if (!['i', 'install'].includes(command) || flag !== '-D' || !spec.startsWith('${own.name}@')) {
  console.error('This npm is a stand-in for the example app. It only runs \`npm i -D ${own.name}@<range>\` and \`npm pack <name>@<version>\`.');
  process.exit(1);
}
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
pkg.devDependencies = { ...pkg.devDependencies, '${own.name}': '^${own.version}' };
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\\n');
const self = path.join('node_modules', '${own.name}');
fs.mkdirSync(self, { recursive: true });
fs.writeFileSync(path.join(self, 'package.json'), JSON.stringify(${JSON.stringify({ name: own.name, version: own.version, repository: own.repository })}, null, 2) + '\\n');
for (const entry of ['harness', 'docs/spec', 'schema']) fs.cpSync(path.join(${JSON.stringify(repository)}, entry), path.join(self, entry), { recursive: true });
`;
}

if (upgrade) {
  if (!fs.existsSync(path.join(app, 'harnesspm.lock.json'))) {
    console.error(`${app} has no harnesspm.lock.json. Run \`init\` there first.`);
    process.exit(1);
  }
  // The app as it is on the default branch, which `diff` compares with.
  git('add', '-A');
  git('commit', '-q', '-m', 'App on @acme/ui 4.2.0');
  spawnSync('git', ['init', '-q', '--bare', '-b', 'main', path.join(root, 'origin.git')]);
  git('remote', 'add', 'origin', path.join(root, 'origin.git'));
  git('push', '-q', 'origin', 'main');
  git('remote', 'set-head', 'origin', 'main');
  git('switch', '-q', '-c', 'upgrade-acme-ui');
  // The new version changes the script, so the lock shows a new hash. Its description stays, so the block does not change.
  install('@acme/ui', '4.3.0', 'acme-ui', ui.extension, {
    ...ui.files,
    'harness/dev.harnesspm/scripts/tokens.mjs':
      ui.files['harness/dev.harnesspm/scripts/tokens.mjs'] + 'if (!Object.keys(tokens).some((name) => name.includes(part))) console.log(`No token has "${part}" in its name.`);\n',
  });
  console.log(`Installed @acme/ui 4.3.0 in ${app}, on the branch upgrade-acme-ui. Run \`sync\` there, then \`diff\`.`);
} else {
  if (fs.existsSync(root) && fs.readdirSync(root).length > 0) {
    console.error(`${root} is not empty. Name a new folder.`);
    process.exit(1);
  }
  write(app, {
    'package.json': json({ name: 'app', version: '1.0.0', private: true, dependencies: { '@acme/ui': '^4.2.0' } }),
    '.gitignore': 'node_modules\n',
  });
  // An install writes a lockfile, and `init` names it with the files to commit.
  installPackages();
  write(root, { 'bin/npm': standInNpm() });
  fs.chmodSync(path.join(root, 'bin/npm'), 0o755);
  fs.mkdirSync(path.join(root, 'home'), { recursive: true });
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: app });
  console.log(`Wrote the example app into ${app}.`);
}
