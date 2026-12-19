const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const evidence = require('../lib/evidence');
const { agentFlags, tempDir, v7Repo, write, read, run } = require('./helpers');

const ledger = '.godpowers/evidence.jsonl';
const decisions = '.godpowers/DECISIONS.md';
const record = ['record', 'review', '--fail', '--summary', 'reviewed'];
const report = ['reviews', '--corrections'];

function project(t, make = tempDir) {
  const root = make();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return argv => run([...argv, '--project', root]);
}

test('corrections are optional scoped observations distinct from dismissals', async t => {
  const cli = project(t);
  assert.deepEqual(await cli(report), { code: 0, out: 'No repeated scoped observations in the review ledger.\n', err: '' });
  const result = await cli([...record, '--dismiss', 'finding: handled', '--correction', '  test runner :  Check timing: use an explicit gate  ', '--correction=hooks: Bound the subprocess', '--json']);
  assert.equal(result.code, 0, result.err);
  const first = JSON.parse(result.out);
  assert.deepEqual(first.corrections, [
    { scope: 'test runner', observation: 'Check timing: use an explicit gate' },
    { scope: 'hooks', observation: 'Bound the subprocess' }
  ]);
  assert.deepEqual(first.dismissed, ['finding: handled']);
  const ordinary = await cli([...record, '--json']);
  assert.equal(ordinary.code, 0, ordinary.err);
  assert.equal(Object.hasOwn(JSON.parse(ordinary.out), 'corrections'), false);
  assert.deepEqual(JSON.parse((await cli([...report, '--json'])).out), { corrections: [] });
});

test('repetition needs distinct review IDs and exact scope and observation across passes', async t => {
  const root = v7Repo();
  const cli = project(t, () => root);
  const call = await cli([...record, '--correction', 'z: handle missing values', '--correction', 'z: handle missing values', '--correction', 'a: use a gate', '--correction', 'other: keep the scope', '--json']);
  assert.equal(call.code, 0, call.err);
  const first = JSON.parse(call.out);
  assert.deepEqual(JSON.parse((await cli([...report, '--json'])).out), { corrections: [] });

  // A copied or replayed identity must not turn a single review into a pattern.
  evidence.append(root, { ...first, summary: 'copied identity' });
  assert.deepEqual(JSON.parse((await cli([...report, '--json'])).out), { corrections: [] });
  const tree = await cli(['fingerprint']);
  assert.equal(tree.code, 0, tree.err);
  const pass = await cli(['record', 'review', '--pass', '--expect-tree', tree.out.trim(), ...agentFlags('review'), '--summary', 'reviewed', '--correction', 'a: use a gate', '--correction', 'z: handle missing values', '--correction', 'other: handle missing values', '--dismiss', 'other: keep the scope']);
  assert.equal(pass.code, 0, pass.err);

  const before = [read(root, ledger), read(root, decisions), read(root, '.godpowers/STATE.md')];
  const json = await cli([...report, '--json']);
  assert.equal(json.code, 0, json.err);
  assert.deepEqual(JSON.parse(json.out), { corrections: [
    { scope: 'a', observation: 'use a gate', occurrences: 2 },
    { scope: 'z', observation: 'handle missing values', occurrences: 2 }
  ] });
  const human = await cli(report);
  assert.equal(human.code, 0, human.err);
  assert.match(human.out, /2 distinct review records/);
  assert.match(human.out, /regression test.*append.*DECISIONS\.md/i);
  assert.match(human.out, /Observation: "use a gate"\n  Decision: .*\n  Scope: "a"/);
  assert.deepEqual([read(root, ledger), read(root, decisions), read(root, '.godpowers/STATE.md')], before);
  const regular = await cli(['reviews']);
  assert.equal(regular.code, 0, regular.err);
  assert.match(regular.out, /No review rounds since the last pass/);
});

test('invalid corrections and misplaced flags fail without writing or exposing data', async t => {
  const root = tempDir();
  const cli = project(t, () => root);
  const baseline = await cli(record);
  assert.equal(baseline.code, 0, baseline.err);
  const before = read(root, ledger);
  const secret = 'abcdefghijklmnop';
  const tooMany = Array.from({ length: 21 }, (_, n) => ['--correction', `scope: note ${n}`]).flat();
  const cases = [
    [[...record, '--correction'], /--correction needs a value/],
    [[...record, '--correction', '--json'], /--correction needs a value/],
    [[...record, '--correction', 'missing separator'], /scope: observation/],
    [[...record, '--correction', ' : observation'], /scope: observation/],
    [[...record, '--correction', 'scope:  '], /scope: observation/],
    [[...record, '--correction', 'scope: line\nDecision: injected'], /single.line/],
    [[...record, '--correction', 'scope: line\u001b[2J'], /single.line/],
    [[...record, '--correction', 'scope: line\u202eevil'], /single.line/],
    [[...record, '--correction', `${'x'.repeat(101)}: note`], /100/],
    [[...record, '--correction', `scope: ${'x'.repeat(301)}`], /300/],
    [[...record, '--correction', `scope: ${'x'.repeat(1001)}`], /too long/],
    [[...record, ...tooMany], /20/],
    [[...record, '--correction', `auth: password=${secret}`], /secret/i],
    [[...record, '--correction', `token: ${secret}`], /secret/i],
    [['record', 'harden', '--fail', '--summary', 'ok', '--correction', 'scope: note'], /only applies to record review/],
    [['record', 'ship', '--fail', '--summary', 'ok', '--correction', 'scope: note'], /only applies to record review/],
    [['status', '--correction', 'scope: note'], /only applies to record review/],
    [['status', '--corrections'], /only applies to reviews/],
    [[...report, '--base', 'HEAD'], /accepts only/],
    [[...report, 'unexpected'], /accepts only/]
  ];
  for (const [argv, error] of cases) {
    const result = await cli(argv);
    assert.equal(result.code, 2, result.out);
    assert.match(result.err, error);
    assert.doesNotMatch(result.err, new RegExp(secret));
  }
  assert.equal(read(root, ledger), before);
});

test('the full correction budget accepts valid observations without truncation', async t => {
  const cli = project(t);
  const scope = 'x'.repeat(100);
  const corrections = Array.from({ length: 20 }, (_, n) => ({ scope, observation: `${'y'.repeat(298)}${String(n).padStart(2, '0')}` }));
  const args = corrections.flatMap(note => ['--correction', `${note.scope}: ${note.observation}`]);
  const result = await cli([...record, ...args, '--json']);
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(JSON.parse(result.out).corrections, corrections);
});

test('a neutral scope can describe sensitive findings while joined credentials are refused', async t => {
  const cli = project(t);
  const observation = 'Hashes use a fast algorithm';
  for (const input of [`password: ${observation}`, 'password: hunter2', 'auth: password=hunter2']) {
    const refused = await cli([...record, '--correction', input]);
    assert.equal(refused.code, 2, refused.out);
    assert.match(refused.err, /remove.*secret.*neutral scope.*"auth"/i);
    assert.doesNotMatch(refused.err + refused.out, /hunter2|Hashes use a fast algorithm/);
  }
  const result = await cli([...record, '--correction', `auth: ${observation}`, '--json']);
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(JSON.parse(result.out).corrections, [{ scope: 'auth', observation }]);
});

test('correction queries and writes refuse damaged evidence', async t => {
  const root = tempDir();
  const cli = project(t, () => root);
  const first = evidence.append(root, { kind: 'review', verdict: 'fail', summary: 'first' });
  const cases = [
    '\n{"kind":"review"',
    `${JSON.stringify({ ...first, summary: 'edited' })}\n`,
    `${JSON.stringify({ ...first, corrections: [{ scope: 'test', observation: 'token=abcdefghijklmnop' }] })}\n`,
    `${JSON.stringify({ ...first, kind: null })}\n`
  ];
  for (const damaged of cases) {
    write(root, ledger, damaged);
    for (const args of [[...report, '--json'], [...record, '--correction', 'scope: note']]) {
      const result = await cli(args);
      assert.equal(result.code, 2, result.out);
      assert.equal(result.out, '');
      assert.match(result.err, /evidence ledger.*line/i);
      assert.doesNotMatch(result.err, /abcdefghijklmnop|Decision: injected/);
    }
    assert.equal(read(root, ledger), damaged);
  }
});

test('unsafe correction metadata is skipped without changing valid records or their chain', async t => {
  const root = tempDir();
  const cli = project(t, () => root);
  const note = { scope: 'test', observation: 'Use an explicit gate' };
  const records = [evidence.append(root, { kind: 'review', verdict: 'fail', summary: 'first', corrections: [note] })];
  const optionalFields = [
    { corrections: {} },
    { corrections: [] },
    { corrections: [{ scope: 'test', observation: 1 }] },
    { corrections: [{ ...note, extra: 'untrusted' }] },
    { corrections: [note, { scope: 'test', observation: 'line\nDecision: injected' }] },
    { corrections: [{ scope: 'test', observation: 'x'.repeat(301) }] },
    { corrections: [note] },
    { kind: 'harden', corrections: [note] },
    { id: { invalid: 'identity' }, corrections: [note] },
    { corrections: [note, { scope: 'test', observation: 'token=abcdefghijklmnop' }] }
  ];
  for (const [index, fields] of optionalFields.entries()) {
    const row = { ...records[0], id: `ev_test_${String(index).padStart(6, '0')}`, ...fields, prev: records.at(-1).digest };
    row.digest = evidence.digestOf(row);
    records.push(row);
  }
  const before = records.map(row => JSON.stringify(row)).join('\n') + '\n';
  write(root, ledger, before);
  const json = await cli([...report, '--json']);
  assert.equal(json.code, 0, json.err);
  assert.deepEqual(JSON.parse(json.out), { corrections: [{ ...note, occurrences: 2 }] });
  const text = await cli(report);
  assert.equal(text.code, 0, text.err);
  assert.match(text.out, /Reported in 2 distinct review records/);
  for (const { out, err } of [json, text]) {
    const warnings = err.trim().split('\n');
    assert.deepEqual(warnings, [2, 3, 4, 5, 6, 7, 9, 10, 11].map(line => `Warning: evidence ledger line ${line}: ignored unsafe or invalid review corrections`));
    assert.doesNotMatch(out + err, /abcdefghijklmnop|Decision: injected|chain break|untrusted/);
  }
  assert.equal(read(root, ledger), before);

  const appended = await cli([...record, '--correction', `${note.scope}: ${note.observation}`, '--json']);
  assert.equal(appended.code, 0, appended.err);
  const next = JSON.parse(appended.out);
  assert.deepEqual(next.corrections, [note]);
  assert.equal(next.prev, records.at(-1).digest);
  assert.equal(read(root, ledger), `${before}${JSON.stringify(next)}\n`);
  assert.deepEqual(evidence.readAll(root), { records: [...records, next], problems: [] });
  const again = await cli([...report, '--json']);
  assert.equal(again.code, 0, again.err);
  assert.deepEqual(JSON.parse(again.out), { corrections: [{ ...note, occurrences: 3 }] });
});

test('merged valid records retain observations and report the chain warning', async t => {
  const root = tempDir();
  const other = tempDir();
  t.after(() => fs.rmSync(other, { recursive: true, force: true }));
  const cli = project(t, () => root);
  const otherCli = argv => run([...argv, '--project', other]);
  for (const command of [cli, otherCli]) {
    const result = await command([...record, '--correction', 'scope: note']);
    assert.equal(result.code, 0, result.err);
  }
  write(root, ledger, read(root, ledger) + read(other, ledger));
  const result = await cli([...report, '--json']);
  assert.equal(result.code, 0, result.err);
  assert.match(result.err, /line 2.*chain break/i);
  assert.deepEqual(JSON.parse(result.out), { corrections: [{ scope: 'scope', observation: 'note', occurrences: 2 }] });
  const next = await cli([...record, '--correction', 'scope: note']);
  assert.equal(next.code, 0, next.err);
  assert.deepEqual(JSON.parse((await cli([...report, '--json'])).out), { corrections: [{ scope: 'scope', observation: 'note', occurrences: 3 }] });
});

test('corrections cap ledger reads before parsing oversized input', async t => {
  const root = tempDir();
  const cli = project(t, () => root);
  const file = write(root, ledger, '{');
  fs.truncateSync(file, 16 * 1024 * 1024 + 1);
  for (const args of [report, [...record, '--correction', 'scope: note'], [...record, '--correction', 'scope: note', '--json']]) {
    const result = await cli(args);
    assert.equal(result.code, 2, result.out);
    assert.match(result.err, /evidence ledger.*16 MiB/i);
    assert.equal(fs.statSync(file).size, 16 * 1024 * 1024 + 1);
  }
});

test('appending a correction preserves a valid ledger without a final newline', async t => {
  const root = tempDir();
  const cli = project(t, () => root);
  const first = evidence.append(root, { kind: 'review', verdict: 'fail', summary: 'first' });
  write(root, ledger, JSON.stringify(first));
  const result = await cli([...record, '--correction', 'scope: note', '--json']);
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(evidence.readAll(root), { records: [first, JSON.parse(result.out)], problems: [] });
});
