const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ab = require('../scripts/ab-eval');
const { tempDir, write, gitRepo, git } = require('./helpers');

const CLAUDE_RESULT = JSON.stringify({ type: 'result', num_turns: 4, total_cost_usd: 0.42, usage: { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 9000, cache_creation_input_tokens: 800 } });

function config(repo, overrides = {}) {
  const agents = tempDir('gp-agents-');
  const writer = write(agents, 'writer.js', "require('fs').writeFileSync('out.txt', 'x'); console.log(process.argv[2]);\n");
  const reporter = write(agents, 'reporter.js', `console.log(${JSON.stringify(CLAUDE_RESULT)});\n`);
  return {
    tasks: [{ id: 'task one', repo, prompt: "add a file named out.txt, don't ask", verify: 'test -f out.txt' }],
    arms: {
      native: { command: `node ${ab.shellQuote(writer)} {prompt}` },
      godpowers: { command: `node ${ab.shellQuote(reporter)} {prompt}`, prompt: '/god {prompt}', env: { GODPOWERS_GATE: 'on' } }
    },
    ...overrides
  };
}

test('quoting, templating, and usage extraction', () => {
  assert.equal(ab.shellQuote("it's"), "'it'\\''s'");
  assert.equal(ab.fill('/god {prompt} and {prompt}', 'x'), '/god x and x');
  assert.deepEqual(ab.extractUsage(CLAUDE_RESULT), { input: 1200, output: 300, cacheRead: 9000, cacheWrite: 800, costUsd: 0.42, turns: 4 });
  const codexEvents = [
    JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 50, output_tokens: 5, cached_input_tokens: 40 } } } }),
    'plain log line',
    '{not json',
    JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 2, cached_input_tokens: 1 } })
  ].join('\n');
  assert.deepEqual(ab.extractUsage(codexEvents), { input: 60, output: 7, cacheRead: 41, cacheWrite: null, costUsd: null, turns: null });
  assert.deepEqual(ab.extractUsage(''), { input: null, output: null, cacheRead: null, cacheWrite: null, costUsd: null, turns: null });
});

test('config validation and run planning', () => {
  const dir = tempDir();
  const bad = (content, pattern) => {
    const file = write(dir, `c-${Math.random()}.json`, JSON.stringify(content));
    assert.throws(() => ab.loadConfig(file), pattern);
  };
  bad({ arms: {} }, /non-empty "tasks"/);
  bad({ tasks: [{ id: 'a', repo: '.', prompt: 'p', verify: 'v' }] }, /"arms" object/);
  bad({ tasks: [{ id: 'a', repo: '.', prompt: 'p' }], arms: { x: { command: '{prompt}' } } }, /missing "verify"/);
  bad({ tasks: [{ id: 'a', repo: '.', prompt: 'p', verify: 'v' }], arms: { x: { command: 'claude -p' } } }, /containing \{prompt\}/);
  const file = write(dir, 'ok.json', JSON.stringify(config('/repo', { repeat: 2 })));
  const runs = ab.planRuns(ab.loadConfig(file));
  assert.equal(runs.length, 4);
  assert.equal(runs[2].prompt, "/god add a file named out.txt, don't ask");
  assert.match(runs[2].command, /'\/god add a file named out\.txt, don'\\''t ask'$/);
});

test('runs each arm in its own worktree and writes results and a summary', t => {
  const temp = tempDir();
  t.mock.method(os, 'tmpdir', () => temp);
  const repo = gitRepo();
  const dir = tempDir();
  const cfg = config(repo, { review: 'echo reviewed' });
  cfg.arms.godpowers.setup = 'node -e "require(\'fs\').writeFileSync(\'armsetup.txt\', \'x\')"';
  cfg.tasks[0].verify = 'test -f out.txt && echo verified';
  const file = write(dir, 'config.json', JSON.stringify(cfg));
  const out = path.join(dir, 'out');
  let log = '';
  const code = ab.main([file, '--out', out], { write: text => { log += text; } });
  assert.equal(code, 0);
  assert.match(log, /running task one \/ native #1/);
  const results = JSON.parse(fs.readFileSync(path.join(out, 'results.json'), 'utf8'));
  const [native, god] = results;
  assert.equal(native.verify, 'pass');
  assert.equal(native.diff.files, 1);
  assert.equal(god.verify, 'fail');
  assert.deepEqual(god.setupExits, [0]);
  assert.equal(god.diff.files, 1, 'the arm setup ran in its own worktree');
  assert.deepEqual(native.setupExits, []);
  assert.match(fs.readFileSync(path.join(out, 'task_one-native-1.verify.txt'), 'utf8'), /verified/);
  assert.equal(god.usage.costUsd, 0.42);
  assert.equal(god.worktree, null);
  assert.match(fs.readFileSync(path.join(out, god.reviewFile), 'utf8'), /reviewed/);
  const summary = fs.readFileSync(path.join(out, 'summary.md'), 'utf8');
  assert.match(summary, /\| task one \| godpowers \| 1 \| fail \|/);
  assert.match(summary, /Interventions \| Ship\? \|/);
  const trials = () => fs.readdirSync(temp).filter(name => name.startsWith('trial-'));
  assert.deepEqual(trials(), [], 'worktrees are removed');
  cfg.tasks[0].ref = 'no-such-ref';
  const broken = write(dir, 'broken.json', JSON.stringify(cfg));
  assert.throws(() => ab.main([broken, '--out', path.join(dir, 'broken')], { write: () => {} }), /git worktree add failed/);
  assert.deepEqual(trials(), [], 'a failed add leaves no directory');
  assert.equal(fs.existsSync(path.join(repo, 'out.txt')), false, 'the source repo is untouched');
});

function removeTrials(t, results) {
  t.after(() => {
    for (const { worktree } of results) fs.rmSync(worktree, { recursive: true, force: true });
  });
}

test('agents and reviewers cannot read the arm from the worktree or its parents', t => {
  const repo = gitRepo();
  const dir = tempDir();
  const cfg = config(repo, { repeat: 2, review: 'pwd && git rev-parse --git-dir' });
  const where = write(dir, 'where.js', 'console.log(process.cwd());\n');
  for (const arm of Object.values(cfg.arms)) arm.command = `node ${ab.shellQuote(where)} {prompt}`;
  const file = write(dir, 'config.json', JSON.stringify(cfg));
  const out = path.join(dir, 'out');
  assert.equal(ab.main([file, '--keep', '--out', out], { write: () => {} }), 0);
  const results = JSON.parse(fs.readFileSync(path.join(out, 'results.json'), 'utf8'));
  removeTrials(t, results);
  assert.equal(results.length, 4);
  for (const run of results) {
    const name = path.basename(run.worktree);
    assert.match(name, /^trial-[A-Za-z0-9]{6}$/);
    assert.match(path.relative(out, run.worktree), /^\.\./, 'arm-named logs are not above the worktree');
    const agent = fs.readFileSync(path.join(out, `task_one-${run.arm}-${run.n}.agent.txt`), 'utf8');
    const review = fs.readFileSync(path.join(out, run.reviewFile), 'utf8');
    for (const text of [agent, review]) {
      assert.ok(text.includes(name));
      assert.doesNotMatch(text, /native|godpowers|task.one/i);
    }
  }
  assert.equal(new Set(results.map(run => run.worktree)).size, 4);
});

test('the documented review command hides project state in both arms', () => {
  const guide = fs.readFileSync(path.join(__dirname, '..', 'docs', 'ab-eval.md'), 'utf8');
  const documented = JSON.parse(`{${/^"review": .*\.godpowers.*$/m.exec(guide)[0]}}`).review;
  const hide = documented.replace(/codex exec .*$/, '');
  assert.notEqual(hide, documented);
  const cli = path.join(__dirname, '..', 'bin', 'godpowers.js');
  for (const [name, seed] of [
    ['ignored', { '.gitignore': '.godpowers/\n' }],
    ['tracked', { '.godpowers/STATE.md': 'saved\n' }]
  ]) {
    const repo = gitRepo();
    for (const [rel, text] of Object.entries(seed)) write(repo, rel, text);
    git(repo, 'add', '-A');
    git(repo, 'commit', '-qm', 'seed');
    const dir = tempDir();
    const cfg = config(repo, { review: `${hide}git status --short --ignored && git ls-files && ls -A` });
    const editor = write(dir, 'edit.js', "require('fs').writeFileSync('out.txt', 'x');\n");
    for (const arm of Object.values(cfg.arms)) arm.command = `node ${ab.shellQuote(editor)} {prompt}`;
    cfg.arms.godpowers.setup = name === 'ignored'
      ? `node ${ab.shellQuote(cli)} init`
      : 'echo changed > .godpowers/STATE.md && echo new > .godpowers/PLAN.md';
    const out = path.join(dir, 'out');
    assert.equal(ab.main([write(dir, 'config.json', JSON.stringify(cfg)), '--out', out], { write: () => {} }), 0);
    const results = JSON.parse(fs.readFileSync(path.join(out, 'results.json'), 'utf8'));
    assert.deepEqual(results[1].setupExits, [0]);
    const [native, god] = results.map(run => fs.readFileSync(path.join(out, run.reviewFile), 'utf8'));
    assert.match(native, /out\.txt/);
    assert.equal(god, native, `${name} project state is identical for the reviewer`);
  }
});

test('dry run, keep, usage, and worktree errors', t => {
  const repo = gitRepo();
  const dir = tempDir();
  const file = write(dir, 'config.json', JSON.stringify(config(repo)));
  let log = '';
  assert.equal(ab.main([file, '--dry-run'], { write: text => { log += text; } }), 0);
  assert.match(log, /task one \/ godpowers #1: \(in .* @ HEAD\) node '.*reporter\.js' '\/god add/);
  let usage = '';
  assert.equal(ab.main([], { write: text => { usage += text; } }), 2);
  assert.match(usage, /usage: node scripts\/ab-eval\.js/);
  const kept = path.join(dir, 'kept');
  ab.main([file, '--keep', '--out', kept], { write: () => {} });
  const results = JSON.parse(fs.readFileSync(path.join(kept, 'results.json'), 'utf8'));
  removeTrials(t, results);
  assert.ok(fs.existsSync(results[0].worktree));
  const broken = write(dir, 'broken.json', JSON.stringify(config(repo, { tasks: [{ id: 'x', repo, ref: 'no-such-ref', prompt: 'p', verify: 'true' }] })));
  assert.throws(() => ab.main([broken, '--out', path.join(dir, 'broken')], { write: () => {} }), /git worktree add failed/);
});
