const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const evidence = require('../lib/evidence');
const gitTools = require('../lib/git');
const { git, read, run, tempDir, v7Repo, write } = require('./helpers');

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
    const args = ['record', kind, '--pass', '--summary', 'clean', '--json'];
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

test('record review stores --reviewer and reviews shows it for each round', async () => {
  const root = v7Repo();
  const failed = await run(['record', 'review', '--fail', '--summary', 'found issues', '--reviewer', 'Codex gpt-6.1-sol (high)'], { cwd: root });
  assert.equal(failed.code, 0, failed.err);
  const passed = await run(['record', 'review', '--pass', '--summary', 'clean', '--reviewer', 'Claude Opus',
    '--expect-tree', gitTools.treeFingerprint(root)], { cwd: root });
  assert.equal(passed.code, 0, passed.err);
  const [first, second] = records(root);
  assert.equal(first.reviewer, 'Codex gpt-6.1-sol (high)');
  assert.equal(second.reviewer, 'Claude Opus');
  await run(['record', 'review', '--fail', '--summary', 'again', '--reviewer', 'Gemini'], { cwd: root });
  const text = await run(['reviews'], { cwd: root });
  assert.match(text.out, /Last passing review: \w{7} at \S+ by Claude Opus: clean/);
  assert.match(text.out, /Round 1: fail \w{7} at \S+ by Gemini: again/);
  const json = JSON.parse((await run(['reviews', '--json'], { cwd: root })).out);
  assert.equal(json.rounds[0].reviewer, 'Gemini');
});

test('a missing, empty, or blank --reviewer stores no field, and the output has no reviewer', async () => {
  const root = v7Repo();
  await run(['record', 'review', '--fail', '--summary', 'one'], { cwd: root });
  await run(['record', 'review', '--fail', '--summary', 'two', '--reviewer', ''], { cwd: root });
  await run(['record', 'review', '--fail', '--summary', 'three', '--reviewer', '   '], { cwd: root });
  for (const record of records(root)) assert.equal(Object.prototype.hasOwnProperty.call(record, 'reviewer'), false);
  const text = await run(['reviews'], { cwd: root });
  assert.doesNotMatch(text.out, / by /);
  assert.match(text.out, /Round 1: fail \w{7} at \S+: one\n/);
});

test('--reviewer is redacted, capped at 100 characters, and works for harden but not ship', async () => {
  const root = v7Repo();
  await run(['record', 'review', '--fail', '--summary', 'x', '--reviewer', 'x'.repeat(250)], { cwd: root });
  await run(['record', 'review', '--fail', '--summary', 'x', '--reviewer', 'bot token=abcdefghijklmnop'], { cwd: root });
  const [long, secret] = records(root);
  assert.equal(long.reviewer.length, 100);
  assert.match(secret.reviewer, /\[redacted\]/);
  assert.doesNotMatch(secret.reviewer, /abcdefghijklmnop/);
  const harden = await run(['record', 'harden', '--pass', '--summary', 'ok', '--reviewer', 'Sec Bot',
    '--expect-tree', gitTools.treeFingerprint(root)], { cwd: root });
  assert.equal(harden.code, 0, harden.err);
  assert.equal(records(root)[2].reviewer, 'Sec Bot');
  const ship = await run(['record', 'ship', '--pass', '--summary', 'ok', '--reviewer', 'Someone'], { cwd: root });
  assert.equal(ship.code, 2);
  assert.match(ship.err, /--reviewer only applies to record review or harden/);
  assert.throws(() => evidence.attest(root, 'ship', { pass: true, summary: 'ok', reviewer: 'x' }), /--reviewer only applies/);
  assert.equal(records(root).length, 3, 'a refused record writes nothing');
});

test('control characters in --reviewer and --summary never reach the terminal', async () => {
  const root = v7Repo();
  const esc = '\u001b';
  const hostile = `Evil${esc}[31m\nRED${esc}]0;title\u0007\u009b`;
  await run(['record', 'review', '--fail', '--summary', `bad${esc}[2J\nline two`, '--reviewer', hostile], { cwd: root });
  await run(['record', 'review', '--pass', '--summary', `fine${esc}[0m`, '--reviewer', hostile,
    '--expect-tree', gitTools.treeFingerprint(root)], { cwd: root });
  const text = await run(['reviews'], { cwd: root });
  assert.equal(text.code, 0, text.err);
  assert.doesNotMatch(text.out.replace(/\n/g, ''), CONTROL);
  assert.match(text.out, /by Evil\[31mRED\]0;title: fine\[0m/);
  const recorded = await run(['record', 'review', '--fail', '--summary', 's', '--reviewer', hostile], { cwd: root });
  assert.doesNotMatch(recorded.out.replace(/\n/g, ''), CONTROL);
});

test('odd reviewer values in a ledger written by someone else still print safely', async () => {
  const root = v7Repo();
  evidence.append(root, { kind: 'review', verdict: 'fail', summary: 's', tree: 't', reviewer: { not: 'a string' } });
  evidence.append(root, { kind: 'review', verdict: 'fail', summary: 's', tree: 't', reviewer: 42 });
  evidence.append(root, { kind: 'review', verdict: 'fail', summary: 's', tree: 't', reviewer: '\u001b\u001b' });
  const text = await run(['reviews'], { cwd: root });
  assert.equal(text.code, 0, text.err);
  assert.doesNotMatch(text.out.replace(/\n/g, ''), CONTROL);
  assert.match(text.out, /Round 2: fail no commit at \S+ by 42: s/);
  assert.match(text.out, /Round 3: fail no commit at \S+: s/);
});
