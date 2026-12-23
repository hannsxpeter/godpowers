const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const cli = require('../lib/cli');
const templates = require('../lib/templates');

function tempDir(prefix = 'gp-test-') {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function isolateHookFiles(t) {
  const base = tempDir('gp-hook-test-');
  const scratch = path.join(base, 'temp');
  const home = path.join(base, 'home');
  fs.mkdirSync(scratch, { mode: 0o700 });
  fs.mkdirSync(home, { mode: 0o700 });
  t.mock.method(os, 'tmpdir', () => scratch);
  t.mock.method(os, 'homedir', () => home);
  if (process.platform === 'win32') t.mock.method(os, 'userInfo', () => ({ homedir: home }));
  if (process.platform === 'darwin') {
    t.mock.method(require('node:child_process'), 'execFileSync', () => path.join(base, 'missing-system-temp'));
  }
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
}

// Hooks skip a slow Git or mkfifo call in production. Test the result of the
// real commands without making correctness depend on a fast spawn.
function allowSlowSpawns(t) {
  t.mock.method(require('node:child_process'), 'spawnSync', (cmd, args, options) => {
    const short = path.basename(cmd) === 'mkfifo' || (cmd === 'git' && args[0] === '--no-pager');
    return spawnSync(cmd, args, short && options?.timeout === 250 ? { ...options, timeout: 5000 } : options);
  });
}

// The machine-local evidence key lives under GODPOWERS_HOME. Tests get their
// own, so they never read or create ~/.godpowers (child processes inherit it).
if (!process.env.GODPOWERS_HOME) process.env.GODPOWERS_HOME = path.join(tempDir('gp-home-'), '.godpowers');

function write(root, rel, content) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

function read(root, rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

/** A git repo with one commit containing src/app.js. */
function gitRepo(prefix) {
  const root = tempDir(prefix);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'commit.gpgsign', 'false');
  write(root, 'src/app.js', 'module.exports = 1;\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  return root;
}

/** STATE.md text. Keys `fast`, `docs`, and `risk` are added to the frontmatter. */
function stateText(overrides = {}) {
  const { fast, docs, risk, ...rest } = overrides;
  const text = templates.stateTemplate({ project: 'demo', goal: 'Ship a demo.', verify: 'node -e "process.exit(0)"', stage: 'build', ...rest });
  const extra = Object.entries({ fast, docs, risk }).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}: ${value}`);
  return extra.length ? text.replace(/\nupdated: /, `\n${extra.join('\n')}\nupdated: `) : text;
}

/** A git repo that is a Godpowers 7 project (state committed). */
function v7Repo(stateOverrides) {
  const root = gitRepo();
  write(root, '.godpowers/STATE.md', stateText(stateOverrides));
  write(root, '.godpowers/DECISIONS.md', templates.decisionsTemplate());
  write(root, '.godpowers/evidence.jsonl', '');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'godpowers');
  return root;
}

/** Run the CLI in-process. Returns { code, out, err }. */
async function run(argv, { cwd, stdin = '', isTTY = false, env = {} } = {}) {
  const chunks = { out: '', err: '' };
  const previous = process.cwd();
  const saved = {};
  for (const [key, value] of Object.entries(env)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
  if (cwd) process.chdir(cwd);
  try {
    const code = await cli.main(argv, {
      out: { write: text => { chunks.out += text; } },
      err: { write: text => { chunks.err += text; } },
      isTTY,
      readStdin: () => stdin
    });
    return { code, out: chunks.out, err: chunks.err };
  } finally {
    process.chdir(previous);
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const REVIEWER = 'anthropic/claude-opus-5-5/xhigh';
const BUILDER = 'openai/gpt-6.2-sol/high';

function agentRoles(kind) {
  return kind === 'review' ? { reviewer: REVIEWER, builders: [BUILDER] } : { reviewer: REVIEWER };
}

function agentFlags(kind) {
  return kind === 'review' ? ['--reviewer', REVIEWER, '--builder', BUILDER] : ['--reviewer', REVIEWER];
}

module.exports = { REVIEWER, BUILDER, agentRoles, agentFlags, tempDir, isolateHookFiles, allowSlowSpawns, write, read, git, gitRepo, stateText, v7Repo, run };
