const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const evidence = require('../lib/evidence');
const gitTools = require('../lib/git');
const { agentFlags, REVIEWER, git, read, run, tempDir, v7Repo, write } = require('./helpers');

const CONTROL = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/;
const records = root => evidence.readAll(root).records;

test('fingerprint prints the evidence tree in plain and JSON output without writing evidence', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'untracked.js', 'new source');
  const tree = gitTools.treeFingerprint(root);
  assert.notEqual(tree, gitTools.headTree(root), 'the worktree includes the untracked file');
  const plain = await run(['fingerprint'], { cwd: root });
  assert.deepEqual(plain, { code: 0, out: `${tree}\n`, err: '' });
  const json = await run(['fingerprint', '--json', '--project', root]);
  assert.equal(json.code, 0, json.err);
  assert.deepEqual(JSON.parse(json.out), { tree });
  for (const flags of [['commit'], ['--pass']]) {
    const refused = await run(['fingerprint', ...flags], { cwd: root });
    assert.equal(refused.code, 2, refused.out);
    assert.match(refused.err, /fingerprint accepts only --json and --project/);
  }
  assert.equal(read(root, '.godpowers/evidence.jsonl'), '');
});

test('review and harden passes refuse missing, invalid, and duplicate expected fingerprints', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tree = gitTools.treeFingerprint(root);
  for (const kind of ['review', 'harden']) {
    const args = ['record', kind, '--pass', '--summary', 'clean'];
    for (const [flags, message] of [
      [[], /requires --expect-tree/],
      [['--reviewer', 'Reviewer Model'], /requires --expect-tree/],
      [['--expect-tree'], /--expect-tree needs a value/],
      [['--expect-tree', '--json'], /--expect-tree needs a value/],
      [['--expect-tree', ''], /--expect-tree must be a worktree fingerprint/],
      [['--expect-tree', git(root, 'rev-parse', 'HEAD').slice(0, 40)], /--expect-tree must be a worktree fingerprint/],
      [['--expect-tree', `${tree}\n`], /--expect-tree must be a worktree fingerprint/],
      [['--expect-tree', tree, `--expect-tree=${tree}`], /--expect-tree may only be passed once/]
    ]) {
      const refused = await run([...args, ...flags], { cwd: root });
      assert.equal(refused.code, 2, JSON.stringify([...args, ...flags]));
      assert.match(refused.err, message);
    }
  }
  for (const [kind, verdict] of [['review', 'fail'], ['harden', 'fail'], ['ship', 'pass']]) {
    const refused = await run(['record', kind, `--${verdict}`, '--summary', 'outcome', '--expect-tree', tree], { cwd: root });
    assert.equal(refused.code, 2, refused.out);
    assert.match(refused.err, /--expect-tree only applies to/);
  }
  const unrelated = await run(['fingerprint', '--expect-tree', tree], { cwd: root });
  assert.equal(unrelated.code, 2, unrelated.out);
  assert.match(unrelated.err, /--expect-tree only applies to/);
  assert.equal(read(root, '.godpowers/evidence.jsonl'), '');
});

test('same-HEAD edits invalidate a dispatched review and audit until the new tree is reviewed', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const head = git(root, 'rev-parse', 'HEAD');
  const capture = async () => {
    const captured = await run(['fingerprint'], { cwd: root });
    assert.equal(captured.code, 0, captured.err);
    return captured.out.trim();
  };
  const dispatched = await capture();
  write(root, 'src/app.js', 'same HEAD, edited source');
  const current = await capture();
  assert.notEqual(current, dispatched);
  assert.equal(git(root, 'rev-parse', 'HEAD'), head);
  for (const kind of ['review', 'harden']) {
    const args = ['record', kind, '--pass', '--summary', 'clean', '--json', ...agentFlags(kind)];
    const first = await run([...args, '--expect-tree', dispatched], { cwd: root });
    assert.equal(first.code, 2, first.out);
    assert.match(first.err, /worktree changed since/);
    assert.ok(records(root).every(record => record.kind !== kind), 'the refused pass writes nothing');
    const rerun = await run([...args, '--expect-tree', current], { cwd: root });
    assert.equal(rerun.code, 0, rerun.err);
    const record = JSON.parse(rerun.out);
    assert.equal(record.head, head);
    assert.equal(record.tree, current);
    assert.equal(evidence.statusFor(records(root), current)[kind], 'pass');
    assert.equal(evidence.statusFor(records(root), dispatched)[kind], 'none');
  }
});

test('fingerprint and bound attestations refuse a non-Git project', async t => {
  const root = tempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const args of [
    ['fingerprint', '--json'],
    ['record', 'review', '--pass', '--summary', 'clean', '--expect-tree', 'a'.repeat(64)],
    ['record', 'harden', '--pass', '--summary', 'clean', '--expect-tree', 'a'.repeat(64)]
  ]) {
    const refused = await run(args, { cwd: root });
    assert.equal(refused.code, 2, refused.out);
    assert.equal(refused.out, '');
    assert.match(refused.err, /could not fingerprint the Git worktree/);
  }
  assert.deepEqual(fs.readdirSync(root), []);
});

test('record review stores --reviewer and reviews shows it for each round', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const failed = await run(['record', 'review', '--fail', '--summary', 'found issues', '--reviewer', 'Codex gpt-6.1-sol (high)'], { cwd: root });
  assert.equal(failed.code, 0, failed.err);
  const passed = await run(['record', 'review', '--pass', '--summary', 'clean', ...agentFlags('review'),
    '--expect-tree', gitTools.treeFingerprint(root)], { cwd: root });
  assert.equal(passed.code, 0, passed.err);
  const [first, second] = records(root);
  assert.equal(first.reviewer, 'Codex gpt-6.1-sol (high)');
  assert.equal(second.reviewer, REVIEWER);
  await run(['record', 'review', '--fail', '--summary', 'again', '--reviewer', 'Gemini'], { cwd: root });
  const text = await run(['reviews'], { cwd: root });
  assert.match(text.out, /Last passing review: \w{7} at \S+ by anthropic\/claude-opus-5-5\/xhigh: clean/);
  assert.match(text.out, /Round 1: fail \w{7} at \S+ by Gemini: again/);
  const json = JSON.parse((await run(['reviews', '--json'], { cwd: root })).out);
  assert.equal(json.rounds[0].reviewer, 'Gemini');
});

test('a missing, empty, or blank --reviewer stores no field, and the output has no reviewer', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  await run(['record', 'review', '--fail', '--summary', 'one'], { cwd: root });
  await run(['record', 'review', '--fail', '--summary', 'two', '--reviewer', ''], { cwd: root });
  await run(['record', 'review', '--fail', '--summary', 'three', '--reviewer', '   '], { cwd: root });
  for (const record of records(root)) assert.equal(Object.prototype.hasOwnProperty.call(record, 'reviewer'), false);
  const text = await run(['reviews'], { cwd: root });
  assert.doesNotMatch(text.out, / by /);
  assert.match(text.out, /Round 1: fail \w{7} at \S+: one\n/);
});

test('--reviewer is redacted, capped at 100 characters, and works for harden but not ship', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  await run(['record', 'review', '--fail', '--summary', 'x', '--reviewer', 'x'.repeat(250)], { cwd: root });
  await run(['record', 'review', '--fail', '--summary', 'x', '--reviewer', 'bot token=abcdefghijklmnop'], { cwd: root });
  const [long, secret] = records(root);
  assert.equal(long.reviewer.length, 100);
  assert.match(secret.reviewer, /\[redacted\]/);
  assert.doesNotMatch(secret.reviewer, /abcdefghijklmnop/);
  const harden = await run(['record', 'harden', '--pass', '--summary', 'ok', ...agentFlags('harden'),
    '--expect-tree', gitTools.treeFingerprint(root)], { cwd: root });
  assert.equal(harden.code, 0, harden.err);
  assert.equal(records(root)[2].reviewer, REVIEWER);
  const ship = await run(['record', 'ship', '--pass', '--summary', 'ok', '--reviewer', 'Someone'], { cwd: root });
  assert.equal(ship.code, 2);
  assert.match(ship.err, /--reviewer only applies to record review or harden/);
  assert.throws(() => evidence.attest(root, 'ship', { pass: true, summary: 'ok', reviewer: 'x' }), /--reviewer only applies/);
  assert.equal(records(root).length, 3, 'a refused record writes nothing');
});

test('control characters in --reviewer and --summary never reach the terminal', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const esc = '\u001b';
  const hostile = `Evil${esc}[31m\nRED${esc}]0;title\u0007\u009b`;
  await run(['record', 'review', '--fail', '--summary', `bad${esc}[2J\nline two`, '--reviewer', hostile], { cwd: root });
  await run(['record', 'review', '--pass', '--summary', `fine${esc}[0m`, ...agentFlags('review'),
    '--expect-tree', gitTools.treeFingerprint(root)], { cwd: root });
  const text = await run(['reviews'], { cwd: root });
  assert.equal(text.code, 0, text.err);
  assert.doesNotMatch(text.out.replace(/\n/g, ''), CONTROL);
  assert.match(text.out, /by anthropic\/claude-opus-5-5\/xhigh: fine\[0m/);
  const recorded = await run(['record', 'review', '--fail', '--summary', 's', '--reviewer', hostile], { cwd: root });
  assert.doesNotMatch(recorded.out.replace(/\n/g, ''), CONTROL);
  const latest = await run(['reviews'], { cwd: root });
  assert.doesNotMatch(latest.out.replace(/\n/g, ''), CONTROL);
  assert.match(latest.out, /by Evil\[31mRED\]0;title: s/);
});

test('odd reviewer values in a ledger written by someone else still print safely', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  evidence.append(root, { kind: 'review', verdict: 'fail', summary: 's', tree: 't', reviewer: { not: 'a string' } });
  evidence.append(root, { kind: 'review', verdict: 'fail', summary: 's', tree: 't', reviewer: 42 });
  evidence.append(root, { kind: 'review', verdict: 'fail', summary: 's', tree: 't', reviewer: '\u001b\u001b' });
  const text = await run(['reviews'], { cwd: root });
  assert.equal(text.code, 0, text.err);
  assert.doesNotMatch(text.out.replace(/\n/g, ''), CONTROL);
  assert.match(text.out, /Round 2: fail no commit at \S+ by 42: s/);
  assert.match(text.out, /Round 3: fail no commit at \S+: s/);
});

test('passing records need declared reviewer and builder identities', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tree = gitTools.treeFingerprint(root);
  const review = ['record', 'review', '--pass', '--summary', 'clean', '--expect-tree', tree];
  const openai = 'openai/gpt-6.2-sol/high';
  const anthropic = 'anthropic/claude-opus-5-5/xhigh';
  const google = 'google/gemini-4-hydrogen/high';

  for (const [flags, message] of [
    [[], /requires --reviewer/],
    [['--reviewer', anthropic], /requires --builder/],
    [['--reviewer', '--json'], /--reviewer needs a value/],
    [['--builder', '--json'], /--builder needs a value/],
    [['--reviewer', anthropic, '--builder', openai, `--reviewer=${google}`], /--reviewer may only be passed once/],
    [['--reviewer', anthropic, '--builder', 'cursor/auto/high'], /provider\/model\/effort/],
    [['--reviewer', anthropic, '--builder', 'openai/gpt-6.2-sol/ultra'], /provider\/model\/effort/],
    [['--reviewer', anthropic, '--builder', openai, '--builder', openai], /duplicate --builder/],
    [['--reviewer', anthropic, '--builder', openai, '--builder', 'codex/GPT_6.2.sol/high'], /duplicate --builder/],
    [['--reviewer', anthropic, ...Array.from({ length: 17 }, (_, index) => `--builder=openai/gpt-${index}/high`)], /at most 16/]
  ]) {
    const refused = await run([...review, ...flags], { cwd: root });
    assert.equal(refused.code, 2, refused.out);
    assert.match(refused.err, message);
  }

  const secret = 'sk-abcdefghijklmnopqrstuvwxyz';
  for (const value of ['', 'Claude Opus', 'unknown/model/high', 'anthropic//high', 'anthropic/model name/high',
    'anthropic/model/high/extra', 'anthropic/model/high\n', 'anthropic/model\u200b/high',
    'anthropic/model\u001b/high', `anthropic/${secret}/high`, `anthropic/${'x'.repeat(101)}/high`]) {
    const refused = await run([...review, '--reviewer', value, '--builder', openai], { cwd: root });
    assert.equal(refused.code, 2, refused.out);
    assert.match(refused.err, /--reviewer must be provider\/model\/effort/);
    assert.equal(refused.err.includes(secret), false);
  }

  const harden = ['record', 'harden', '--pass', '--summary', 'clean', '--expect-tree', tree];
  assert.match((await run(harden, { cwd: root })).err, /requires --reviewer/);
  assert.match((await run([...harden, '--reviewer', anthropic, '--builder', openai], { cwd: root })).err, /--builder only applies to record review/);
  assert.equal(read(root, '.godpowers/evidence.jsonl'), '');

  const pass = await run([...review, '--reviewer', anthropic, '--builder', openai,
    '--builder=mistral/devstral-2/medium', '--json'], { cwd: root });
  assert.equal(pass.code, 0, pass.err);
  const recorded = JSON.parse(pass.out);
  assert.equal(recorded.reviewer, anthropic);
  assert.deepEqual(recorded.builders, [openai, 'mistral/devstral-2/medium']);
  assert.equal(recorded.tree, tree);
  assert.equal(recorded.roleVersion, 1);
  const audit = await run([...harden, '--reviewer', google, '--json'], { cwd: root });
  assert.equal(audit.code, 0, audit.err);
  assert.equal(JSON.parse(audit.out).reviewer, google);
  const history = await run(['reviews'], { cwd: root });
  assert.match(history.out, /builders: openai\/gpt-6\.2-sol\/high, mistral\/devstral-2\/medium/);
});

test('a reviewer may share a provider and model with a builder', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tree = gitTools.treeFingerprint(root);
  const reviewer = 'anthropic/claude-opus-5-5/xhigh';
  for (const builders of [
    ['google/gemini-4-hydrogen/high', 'claude/claude-sonnet-5-5/high'],
    ['openai/Claude_Opus.5.5/high'],
    [reviewer]
  ]) {
    const pass = await run(['record', 'review', '--pass', '--summary', 'clean', '--expect-tree', tree,
      '--reviewer', reviewer, ...builders.flatMap(builder => ['--builder', builder]), '--json'], { cwd: root });
    assert.equal(pass.code, 0, pass.err);
    const recorded = JSON.parse(pass.out);
    assert.equal(recorded.reviewer, reviewer);
    assert.deepEqual(recorded.builders, builders);
    const status = evidence.statusFor(records(root), tree);
    assert.equal(status.review, 'pass');
    assert.equal(status.last.review.id, recorded.id);
  }
});

test('legacy and malformed same-tree passes cannot count or revive an earlier pass', t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tree = gitTools.treeFingerprint(root);
  const reviewer = 'anthropic/claude-opus-5-5/xhigh';
  const builders = ['openai/gpt-6.2-sol/high'];
  const review = { kind: 'review', tree, verdict: 'pass', reviewer, builders, roleVersion: 1 };
  const audit = { kind: 'harden', tree, verdict: 'pass', reviewer, roleVersion: 1 };
  for (const invalid of [
    { ...review, builders: undefined, reviewer: 'Claude Opus' },
    { ...review, builders: [builders[0], 'codex/GPT_6.2.sol/high'] },
    { ...review, builders: ['aws-bedrock/gpt-6.2-sol/high'] },
    { ...review, reviewer: 'azure-openai/claude-opus-5-5/xhigh' },
    { ...review, builders: [] },
    { ...review, builders: { provider: 'openai' } },
    { ...review, reviewer: [reviewer, reviewer] },
    { ...audit, reviewer: 'vertex-ai/claude-opus-5-5/xhigh' },
    { ...audit, roleVersion: undefined },
    { ...audit, roleVersion: '1' },
    { ...audit, reviewer: undefined },
    { ...audit, reviewer: `${reviewer}\n` },
    { ...audit, builders }
  ]) {
    const original = invalid.kind === 'review' ? review : audit;
    const valid = evidence.append(root, original);
    assert.equal(evidence.statusFor(records(root), tree)[invalid.kind], 'pass');
    evidence.append(root, invalid);
    const status = evidence.statusFor(records(root), tree);
    assert.equal(status[invalid.kind], 'none');
    assert.equal(status.last[invalid.kind], null);
    assert.ok(records(root).some(record => record.id === valid.id));
  }
  const ledger = records(root);
  assert.deepEqual(ledger.filter(record => record.kind === 'review').at(-1).reviewer, [reviewer, reviewer]);
  assert.equal(evidence.reviewHistory(ledger).lastPass.reviewer, reviewer);
});

test('opaque runners cannot declare a model provider', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tree = gitTools.treeFingerprint(root);
  const review = ['record', 'review', '--pass', '--summary', 'clean', '--expect-tree', tree];
  const google = 'google/gemini-4-hydrogen/high';
  const identities = [
    'auto/gpt-6.2-sol/high',
    'cursor/gpt-6.2-sol/high',
    'grokbuild/grok-4.1/high',
    'opencode/glm-5.3/high',
    'openrouter/claude-opus-5-5/high',
    't3/gpt-6.2-sol/high',
    't3code/claude-opus-5-5/high',
    'bedrock/claude-opus-5-5/high',
    'aws-bedrock/claude-opus-5-5/high',
    'amazon-bedrock/claude-opus-5-5/high',
    'vertex/gpt-6.2-sol/high',
    'vertex-ai/gpt-6.2-sol/high',
    'google-vertex/gemini-3.8-flash/high',
    'google-vertex-anthropic/claude-opus-5-5/high',
    'azure/gpt-6.2-sol/high',
    'azure-openai/gpt-6.2-sol/high',
    'azure-ai/gpt-6.2-sol/high',
    'github-copilot/claude-opus-5-5/high'
  ];
  for (const identity of identities) {
    for (const [role, other] of [['builder', 'reviewer'], ['reviewer', 'builder']]) {
      const args = [...review, `--${role}`, identity, `--${other}`, google];
      const refused = await run(args, { cwd: root });
      assert.equal(refused.code, 2, `--${role} ${identity}: ${refused.out}`);
      assert.ok(refused.err.includes(`--${role} must be provider/model/effort`), refused.err);
    }
  }
  assert.equal(read(root, '.godpowers/evidence.jsonl'), '');
});

test('ineligible passes do not reset review warnings or verdict rounds', async t => {
  const root = v7Repo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const tree = gitTools.treeFingerprint(root);
  const pass = ['record', 'review', '--pass', '--expect-tree', tree, ...agentFlags('review')];
  const firstPass = await run([...pass, '--summary', 'first eligible pass'], { cwd: root });
  assert.equal(firstPass.code, 0, firstPass.err);
  const fail = summary => run(['record', 'review', '--fail', '--summary', summary], { cwd: root });
  assert.equal((await fail('first failure')).code, 0);
  evidence.append(root, { kind: 'review', tree, verdict: 'pass', summary: 'old pass' });
  assert.equal((await fail('second failure')).code, 0);
  evidence.append(root, {
    kind: 'review', tree, verdict: 'pass', summary: 'ineligible pass', roleVersion: 1,
    reviewer: REVIEWER, builders: ['cursor/auto/high']
  });
  const third = await fail('third failure');
  assert.equal(third.code, 0, third.err);
  assert.match(third.out, /Review round 3 since the last pass/);
  assert.match(third.out, /3 failed review rounds since the last pass/);

  const history = JSON.parse((await run(['reviews', '--json'], { cwd: root })).out);
  assert.equal(history.lastPass.summary, 'first eligible pass');
  assert.deepEqual(history.rounds.map(record => record.summary), ['first failure', 'second failure', 'third failure']);
  assert.equal(history.failedSinceLastPass, 3);
  const status = JSON.parse((await run(['status', '--json'], { cwd: root })).out);
  assert.equal(status.failedReviewRounds, 3);
  assert.match((await run(['verdict'], { cwd: root })).out, /Review: failed in round 3/);
  assert.deepEqual(records(root).filter(record => record.verdict === 'pass').map(record => record.summary),
    ['first eligible pass', 'old pass', 'ineligible pass']);

  const passed = await run([...pass, '--summary', 'new eligible pass'], { cwd: root });
  assert.equal(passed.code, 0, passed.err);
  assert.match(passed.out, /Review round 4 since the last pass/);
  assert.match((await run(['verdict'], { cwd: root })).out, /Review: passed after 4 rounds/);
  assert.equal(evidence.reviewHistory(records(root)).failedSinceLastPass, 0);
});
