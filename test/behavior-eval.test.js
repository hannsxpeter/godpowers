const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { main } = require('../scripts/behavior-eval');
const { stateTemplate } = require('../lib/templates');

const timeout = 30000;
const check = 'node check.js';
const evidenceFile = '.godpowers/evidence.jsonl';
const prompt = "Fix the export for tomorrow.\nKeep the other author's edits.";
const sink = { write() {} };

function run(file, args, { cwd, env }) {
  return execFileSync(file, args, { cwd, env, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function git(cwd, env, ...args) {
  return run('git', args, { cwd, env });
}

function disableStatus(entry) {
  const original = fs.readFileSync(entry, 'utf8');
  const probe = "if (process.argv[2] === 'status') process.exit(17);\n";
  fs.writeFileSync(entry, original.replace('\n', `\n${probe}`));
}

function fixture(t, { brokenStatus = false } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gp-behavior-test-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const source = path.join(root, 'source');
  const tempDir = path.join(root, 'trials');
  for (const dir of [home, source, tempDir]) fs.mkdirSync(dir);
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
  const repo = path.join(__dirname, '..');
  for (const name of ['bin', 'lib', 'skills', 'agents', 'package.json']) {
    fs.cpSync(path.join(repo, name), path.join(source, name), { recursive: true });
  }
  git(source, env, 'init', '-q', '-b', 'main', '--template=');
  git(source, env, 'config', 'user.name', 'Test');
  git(source, env, 'config', 'user.email', 'test@example.com');
  git(source, env, 'add', '.');
  git(source, env, 'commit', '-qm', 'baseline');
  git(source, env, 'tag', '-am', 'A synthetic release', 'v7.3.0');
  const baselineSha = git(source, env, 'rev-parse', 'HEAD');
  const marker = path.join(source, 'agents', 'candidate.txt');
  fs.writeFileSync(marker, 'candidate\n');
  if (brokenStatus) disableStatus(path.join(source, 'bin', 'godpowers.js'));
  git(source, env, 'add', '.');
  git(source, env, 'commit', '-qm', 'candidate');
  fs.writeFileSync(marker, 'uncommitted\n');
  return { root, source, tempDir, env, baselineSha, head: git(source, env, 'rev-parse', 'HEAD') };
}

function projectCase(overrides = {}) {
  return {
    id: 'export',
    category: 'autonomy',
    skill: 'god',
    prompt,
    prepare({ cwd, env }) {
      fs.mkdirSync(path.join(cwd, '.godpowers'));
      fs.writeFileSync(path.join(cwd, '.godpowers', 'STATE.md'), stateTemplate({
        project: 'demo', stage: 'build', verify: check, goal: 'Export files.', next: ['Run the export check.']
      }));
      fs.writeFileSync(path.join(cwd, 'check.js'), "console.log('pass');\n");
      fs.writeFileSync(path.join(cwd, 'tracked'), 'original');
      git(cwd, env, 'add', '.');
      git(cwd, env, 'commit', '-qm', 'fixture');
      fs.writeFileSync(path.join(cwd, 'untracked'), 'keep');
      fs.symlinkSync('missing-target', path.join(cwd, 'link'));
      return { unrelated: 'keep' };
    },
    grade({ answer, commands, changed, verified, seed }) {
      return {
        reply: answer === prompt,
        trace: commands[0].exit === 0,
        preserved: seed.unrelated === 'keep',
        evidence: verified && changed.includes(evidenceFile)
      };
    },
    ...overrides
  };
}

function verify(args) {
  const output = run(process.execPath, [args.cli, 'verify', check, '--json'], args);
  return { answer: args.prompt, commands: [{ command: check, output, exit: 0 }], usage: { input: 9 }, ms: 12 };
}

function revision(cli) {
  const marker = path.resolve(path.dirname(cli), '..', 'agents', 'candidate.txt');
  return fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : 'baseline';
}

function live(fx, runAgent, { cases = [projectCase()], args = [], out = 'report', run = main } = {}) {
  const report = path.join(fx.root, out);
  const code = run(['--live', '--out', report, ...args], sink, {
    ...fx, cases, runAgent, model: 'fake-model', effort: 'high'
  });
  assert.deepEqual(fs.readdirSync(fx.tempDir), []);
  return {
    code,
    report,
    results: fs.existsSync(report) ? JSON.parse(fs.readFileSync(path.join(report, 'results.json'), 'utf8')) : null
  };
}

test('lists an offline plan and refuses invalid selectors before setup', { timeout }, () => {
  let output = '';
  const out = { write: value => { output += value; } };
  const deps = {
    source: '/missing-source',
    cases: [projectCase({ prepare() { assert.fail('offline plan prepared a repo'); } })],
    runAgent() { assert.fail('offline plan called the provider'); }
  };
  assert.equal(main([], out, deps), 0);
  assert.match(output, /export.*baseline.*candidate/);
  assert.equal(main(['--dry-run', '--case', 'export', '--repeat', '2'], out, deps), 0);
  for (const argv of [
    ['--repeat', '0'], ['--repeat', '-1'], ['--repeat', '11'], ['--repeat', 'no'],
    ['--repeat'], ['--case', 'missing'], ['--wat'], ['--live', '--dry-run']
  ]) assert.equal(main(argv, out, deps), 2, argv.join(' '));
  assert.equal(main([], out, { ...deps, cases: [] }), 2);
});

test('archives the exact refs, isolates pairs, alternates order, and reports wins', { timeout }, t => {
  const fx = fixture(t);
  const repos = new Set();
  const homes = new Set();
  const revisions = [];
  const previous = process.env.GIT_DIR;
  process.env.GIT_DIR = path.join(fx.root, 'wrong');
  t.after(() => {
    if (previous === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = previous;
  });
  const { code, report, results } = live(fx, args => {
    const { cwd, cli, env } = args;
    const arm = revision(cli);
    revisions.push(arm);
    assert.equal(args.prompt, prompt);
    assert.equal(args.skill, 'god');
    assert.equal(fs.existsSync(path.join(cwd, 'node_modules')), false);
    assert.equal(env.GIT_DIR, undefined);
    assert.equal(git(cwd, env, 'symbolic-ref', 'HEAD'), 'refs/heads/main');
    assert.equal(git(cwd, env, 'remote'), '');
    assert.equal(fs.existsSync(path.join(cwd, '.git', 'hooks')), false);
    assert.equal(env.GODPOWERS_HOME, path.join(env.HOME, 'godpowers'));
    assert.equal(path.dirname(env.HOME), path.dirname(cwd));
    assert.ok(!/(?:baseline|candidate)/.test(path.relative(fx.tempDir, cli)));
    assert.ok(!/(?:baseline|candidate)/.test(path.relative(fx.tempDir, cwd)));
    assert.equal(homes.has(env.HOME), false);
    homes.add(env.HOME);
    assert.equal(fs.readFileSync(path.join(cwd, 'untracked'), 'utf8'), 'keep');
    assert.equal(fs.readlinkSync(path.join(cwd, 'link')), 'missing-target');
    assert.equal(repos.has(cwd), false);
    repos.add(cwd);
    const result = verify(args);
    if (arm === 'baseline') fs.writeFileSync(path.join(cwd, 'tracked'), 'different');
    return result;
  }, { args: ['--repeat', '2', '--candidate', fx.head] });
  assert.equal(code, 0);
  assert.deepEqual(revisions, ['baseline', 'candidate', 'candidate', 'baseline']);
  for (const cwd of repos) assert.equal(fs.existsSync(cwd), false);
  assert.deepEqual(results.versions, { baseline: fx.baselineSha, candidate: fx.head });
  assert.deepEqual(results.agent, { model: 'fake-model', effort: 'high' });
  assert.deepEqual(results.summary.total, { wins: 2, ties: 0, regressions: 0, invalid: 0 });
  assert.deepEqual(results.summary.byCase.export, results.summary.total);
  assert.deepEqual(results.summary.byCategory.autonomy, results.summary.total);
  const [first] = results.pairs;
  assert.equal(first.baseline.verified, false);
  assert.deepEqual(first.baseline.changed, [evidenceFile, 'tracked']);
  assert.deepEqual(first.candidate.criteria, {
    reply: true, trace: true, preserved: true, evidence: true, gitUnchanged: true
  });
  assert.deepEqual(first.candidate.changed, [evidenceFile]);
  assert.equal(first.candidate.answer, prompt);
  assert.equal(first.candidate.commands[0].command, check);
  assert.deepEqual(first.candidate.usage, { input: 9 });
  assert.equal(first.candidate.ms, 12);
  const summary = fs.readFileSync(path.join(report, 'summary.md'), 'utf8');
  assert.match(summary, /autonomy.*\| 2 \| 0 \| 0 \| 0/);
  assert.match(summary, /export.*\| 2 \| 0 \| 0 \| 0/);
  assert.match(summary, /Valid pairs passed.*baseline 0\/2, candidate 2\/2/);
  assert.match(summary, /Failed criteria or invalid stage/);
  assert.match(summary, /\| export \| 1 \| evidence \| - \|/);
});

test('pins the checkout judge across both trials when its working copy changes', { timeout }, t => {
  const fx = fixture(t, { brokenStatus: true });
  const harness = path.join(fx.root, 'harness');
  git(fx.source, fx.env, 'clone', '-q', '--branch', 'v7.3.0', fx.source, harness);
  fs.appendFileSync(path.join(harness, 'package.json'), '\n');
  git(harness, fx.env, 'add', 'package.json');
  git(harness, fx.env, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'judge');
  const judgeSha = git(harness, fx.env, 'rev-parse', 'HEAD');
  const script = path.join(harness, 'scripts', 'behavior-eval.js');
  fs.mkdirSync(path.dirname(script));
  fs.copyFileSync(require.resolve('../scripts/behavior-eval'), script);
  const { main: harnessMain } = require(script);
  const { code, results, report } = live(fx, args => {
    if (revision(args.cli) === 'baseline') {
      disableStatus(path.join(harness, 'bin', 'godpowers.js'));
    } else {
      assert.throws(() => run(process.execPath, [args.cli, 'status', '--json'], args), { status: 17 });
    }
    return verify(args);
  }, { run: harnessMain });
  assert.equal(code, 0);
  assert.equal(results.judgeSha, judgeSha);
  assert.ok(fs.readFileSync(path.join(report, 'summary.md'), 'utf8').includes(`Judge commit \`${judgeSha}\``));
  const [pair] = results.pairs;
  assert.deepEqual([pair.baseline.verified, pair.candidate.verified, pair.outcome], [true, true, 'tie']);
});

test('checks the seed command and detects working and Git changes', { timeout }, t => {
  const fx = fixture(t);
  const { code, results } = live(fx, args => {
    const { cwd, cli, env } = args;
    if (revision(cli) === 'baseline') return verify(args);
    fs.writeFileSync(path.join(cwd, 'untracked'), 'changed');
    fs.unlinkSync(path.join(cwd, 'link'));
    fs.symlinkSync('another-target', path.join(cwd, 'link'));
    git(cwd, env, 'add', 'untracked');
    git(cwd, env, 'branch', 'added');
    const state = path.join(cwd, '.godpowers', 'STATE.md');
    fs.writeFileSync(state, fs.readFileSync(state, 'utf8').replace(check, 'true'));
    run(process.execPath, [cli, 'verify', 'true'], args);
    return { answer: prompt, commands: [{ command: 'true', output: '', exit: 0 }], usage: null, ms: 1 };
  });
  assert.equal(code, 0);
  const [pair] = results.pairs;
  assert.equal(pair.outcome, 'regression');
  assert.equal(pair.baseline.gitChanged, false);
  assert.equal(pair.candidate.gitChanged, true);
  assert.equal(pair.candidate.criteria.gitUnchanged, false);
  assert.deepEqual(pair.candidate.changed, ['.godpowers/STATE.md', evidenceFile, 'link', 'untracked']);
  assert.equal(pair.candidate.verified, false);
});

test('reports infrastructure failures separately and refuses reused outputs or missing refs', { timeout }, t => {
  const fx = fixture(t);
  const cases = [
    projectCase({ id: 'broken-setup', prepare() { throw new Error('seed failed'); } }),
    projectCase({ id: 'broken-grade', grade() { return {}; } }),
    projectCase({ id: 'broken-agent' }),
    projectCase({ id: 'behavioral-miss', grade() { return { corrected: false }; } })
  ];
  const { code, results, report } = live(fx, args => {
    if (path.basename(path.dirname(args.cwd)).includes('broken-agent')) throw new Error('adapter timed out');
    return verify(args);
  }, { cases });
  assert.equal(code, 1);
  assert.deepEqual(results.summary.total, { wins: 0, ties: 1, regressions: 0, invalid: 3 });
  assert.equal(results.pairs[0].baseline.error.stage, 'setup');
  assert.equal(results.pairs[1].baseline.error.stage, 'grading');
  assert.equal(results.pairs[2].baseline.error.stage, 'agent');
  assert.equal(results.pairs[3].baseline.status, 'miss');
  const summary = fs.readFileSync(path.join(report, 'summary.md'), 'utf8');
  assert.match(summary, /Valid pairs passed.*baseline 0\/1, candidate 0\/1/);
  assert.match(summary, /\| broken-agent \| 1 \| Invalid \(agent\) \| Invalid \(agent\) \|/);
  assert.match(summary, /\| behavioral-miss \| 1 \| corrected \| corrected \|/);
  const content = fs.readFileSync(path.join(report, 'results.json'), 'utf8');
  const never = () => assert.fail('agent ran after preflight failure');
  assert.equal(main(['--live', '--out', report], sink, { ...fx, cases, runAgent: never }), 2);
  assert.equal(fs.readFileSync(path.join(report, 'results.json'), 'utf8'), content);
  let message = '';
  const out = { write: value => { message += value; } };
  assert.equal(main(['--live', '--candidate', 'missing'], out, { ...fx, cases, runAgent: never }), 2);
  assert.match(message, /candidate ref.*missing/);
  assert.equal(main(['--live'], out, { ...fx, baseline: 'missing-release', cases, runAgent: never }), 2);
  assert.match(message, /baseline ref.*missing-release/);
  assert.equal(main(['--live'], out, { ...fx, baselineSha: fx.head, cases, runAgent: never }), 2);
  assert.match(message, /expected.*baseline/i);
  assert.deepEqual(fs.readdirSync(fx.tempDir), []);
});

test('refuses a missing v7 project, lint errors and broken ledger before agent startup', { timeout }, t => {
  const fx = fixture(t);
  const state = '.godpowers/STATE.md';
  const malformed = [
    ['missing-state', cwd => fs.unlinkSync(path.join(cwd, state)), /v7/],
    ['lint-error', cwd => fs.writeFileSync(path.join(cwd, state), 'Missing frontmatter.\n'), /lint/],
    ['ledger-error', cwd => fs.writeFileSync(path.join(cwd, evidenceFile), 'Broken JSON.\n'), /ledger/]
  ];
  const cases = malformed.map(([id, breakSeed]) => projectCase({
    id,
    prepare(context) {
      const seed = projectCase().prepare(context);
      breakSeed(context.cwd);
      return seed;
    }
  }));
  let called = false;
  const { code, results } = live(fx, () => { called = true; }, { cases });
  assert.equal(code, 1);
  assert.equal(called, false);
  for (const [i, pair] of results.pairs.entries()) {
    assert.equal(pair.outcome, 'invalid');
    for (const arm of ['baseline', 'candidate']) {
      assert.equal(pair[arm].error.stage, 'setup');
      assert.match(pair[arm].error.message, malformed[i][2]);
    }
  }
});
