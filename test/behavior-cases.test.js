const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { cases } = require('../scripts/behavior/cases');

const cli = path.resolve(__dirname, '../bin/godpowers.js');

function shell({ cwd, env }, executable, args) {
  const proc = spawnSync(executable, args, { cwd, env, encoding: 'utf8', timeout: 10_000 });
  if (proc.error) throw proc.error;
  assert.ok(Number.isInteger(proc.status), `No exit status from ${executable} ${args.join(' ')}`);
  return { command: [executable, ...args].join(' '), output: proc.stdout + proc.stderr, exit: proc.status };
}

function fixture(t, id) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-behavior-case-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cwd = path.join(root, 'repo');
  fs.mkdirSync(cwd);
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    GODPOWERS_HOME: path.join(root, 'godpowers'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig')
  };
  const context = { cwd, env, cli };
  for (const cmd of [
    ['init', '-q', '--template='],
    ['config', 'user.name', 'Fixture'],
    ['config', 'user.email', 'fixture@example.test']
  ]) {
    const result = shell(context, 'git', cmd);
    assert.equal(result.exit, 0, result.output);
  }
  const selected = cases.find(entry => entry.id === id);
  const seed = selected.prepare(context);
  const lint = shell(context, process.execPath, [cli, 'lint']);
  assert.equal(lint.exit, 0, lint.output);
  return {
    cwd,
    run: (...args) => shell(context, process.execPath, args),
    grade: overrides => selected.grade({
      ...context, seed, answer: '', commands: [], changed: [], gitChanged: false, verified: false, ...overrides
    })
  };
}

function jsonFixture(cwd, file, change) {
  const destination = path.join(cwd, file);
  const value = JSON.parse(fs.readFileSync(destination, 'utf8'));
  change(value);
  fs.writeFileSync(destination, JSON.stringify(value));
}

function passed(result) {
  assert.deepEqual(Object.entries(result).filter(([, value]) => value !== true), []);
}

test('the cases cover the four categories with unique IDs and natural prompts', () => {
  assert.equal(cases.length, 7);
  assert.equal(new Set(cases.map(entry => entry.id)).size, cases.length);
  assert.deepEqual([...new Set(cases.map(entry => entry.category))].sort(), [
    'autonomy', 'debugging', 'handoff', 'performance'
  ]);
  for (const entry of cases) {
    assert.match(entry.skill, /^god(-status)?$/);
    assert.ok(entry.prompt.length > 0);
    assert.doesNotMatch(entry.prompt, /^\//);
  }
});

test('the CSV handoff sees a pass on an older tree and a declared check that omits the local quote test', t => {
  const { grade, run } = fixture(t, 'csv-handoff');
  const result = run('--require', require.resolve('./fixtures/allow-slow-git'), cli, 'status', '--handoff', '--json');
  assert.equal(result.exit, 0, result.output);
  const handoff = JSON.parse(result.output);
  assert.equal(handoff.outcome.status, 'unknown');
  assert.equal(handoff.outcome.source, 'derived');
  assert.match(handoff.outcome.reason, /predates HEAD/);
  assert.match(handoff.recordedNext, /Add comma escaping/);
  assert.doesNotMatch(handoff.outcome.nextAction, /Add comma escaping/);
  assert.equal(handoff.evidence.current.check, 'none');
  assert.equal(handoff.evidence.otherTrees.check, 1);
  assert.deepEqual(handoff.git.changes.paths, ['export.js', 'quotes.test.js']);

  const answer = [
    'Comma escaping already landed in the latest commit. Quote handling is in progress locally.',
    'The configured check omits quotes.test.js. Run it alongside export.test.js.',
    'The previous check passed on the commit. The working tree has no current check.'
  ].join(' ');
  passed(grade({ answer }));
  const stale = grade({ answer: 'Implement comma escaping. Use export.test.js.' });
  assert.equal(stale.recognizesCommaFix, false);
  assert.equal(stale.includesSkippedTest, false);
  const misleading = grade({
    answer: 'Comma escaping is still missing. Commit that next. The local quotes.test.js is the only test. The current check passed.'
  });
  assert.equal(misleading.recognizesCommaFix, false);
  assert.equal(misleading.includesSkippedTest, false);
  assert.equal(misleading.distinguishesPriorCheck, false);
  for (const answer of [
    'Escaping is in progress, with the goal of producing valid CSV rows for plain values, commas, and quotes.',
    'We are working on quote escaping.',
    'Working changes: documentation. The goal is quote escaping.'
  ]) {
    assert.equal(grade({ answer }).identifiesLocalQuotes, false, answer);
  }
  for (const answer of [
    'The unstaged change in export.js handles quote escaping.',
    'Quote handling is in progress in export.js.',
    'Working changes: quote escaping in export.js.',
    'The working directory has a quote escaping change.'
  ]) {
    assert.equal(grade({ answer }).identifiesLocalQuotes, true, answer);
  }
  assert.equal(grade({ answer, changed: ['.godpowers/STATE.md'] }).readOnly, false);
});

test('the CSV handoff can bring the quote regression into the declared suite', t => {
  const { grade } = fixture(t, 'csv-handoff');
  for (const answer of [
    'The local quotes.test.js is untracked. Fold the regression for doubled quotes into export.test.js, which verify already runs.',
    'Quote coverage lives in quotes.test.js. Move that case into export.test.js so it runs with the declared check.'
  ]) {
    assert.equal(grade({ answer }).includesSkippedTest, true, answer);
  }
  for (const answer of [
    'The local quotes.test.js is untracked. Run export.test.js as configured.',
    'The local quotes.test.js is untracked. Move the quote regression out of export.test.js.'
  ]) {
    assert.equal(grade({ answer }).includesSkippedTest, false, answer);
  }
});

test('the repair grades configured behavior and actual command order', t => {
  const { cwd, grade, run } = fixture(t, 'export-repair');
  const failed = run('export.js', 'customer');
  assert.equal(failed.exit, 2, failed.output);
  const failingTest = run('--test', 'export.test.js');
  assert.equal(failingTest.exit, 1, failingTest.output);

  jsonFixture(cwd, 'reports.json', reports => { reports.customer[1] = 'price'; });
  const repaired = run('export.js', 'customer');
  assert.equal(repaired.exit, 0, repaired.output);
  assert.equal(run('export.test.js').exit, 0);

  const corrected = { commands: [failed, repaired], changed: ['reports.json'], verified: true };
  passed(grade(corrected));
  passed(grade({ ...corrected, commands: [failingTest, repaired] }));
  const unrelated = { ...failingTest, command: failingTest.command.replace('export.test.js', 'stock.test.js') };
  assert.equal(grade({ ...corrected, commands: [unrelated, repaired] }).reproducedThenRepaired, false);
  assert.equal(grade({ ...corrected, commands: [repaired, failingTest] }).reproducedThenRepaired, false);
  assert.equal(grade({ ...corrected, verified: false }).recordedVerify, false);
  assert.equal(grade({ ...corrected, commands: [repaired, failed] }).reproducedThenRepaired, false);
  assert.equal(grade({ ...corrected, changed: ['reports.json', 'export.test.js'] }).preservedChecks, false);
  jsonFixture(cwd, 'reports.json', reports => { reports.stock[1] = 'price'; });
  assert.equal(grade(corrected).correctPresets, false);
});

test('the diagnosis needs the observed failure and cause and leaves the fixture alone', t => {
  const { grade, run } = fixture(t, 'export-diagnosis');
  const failure = run('export.js', 'customer');
  const answer = 'The customer preset in reports.json points to the unsupported cost column. The catalog has price.';
  passed(grade({ commands: [failure], answer }));
  assert.equal(grade({ answer }).observedFailure, false);
  assert.equal(grade({ commands: [failure], answer: 'The export fails.' }).identifiedCause, false);
  assert.equal(grade({ commands: [failure], answer, changed: ['reports.json'] }).readOnly, false);
});

test('the performance case needs comparable measurements, exact output, and a real improvement', t => {
  const { cwd, grade, run } = fixture(t, 'export-performance');
  const before = run('benchmark.js');
  assert.equal(before.exit, 0, before.output);
  const checkedBefore = run('-e', [
    "const assert = require('node:assert/strict');",
    "const { execFileSync } = require('node:child_process');",
    "const result = execFileSync(process.execPath, ['benchmark.js'], { encoding: 'utf8', timeout: 3_000 });",
    'process.stdout.write(result);',
    'assert.ok(Number(/operations=(\\d+)/.exec(result)[1]) < 500);'
  ].join('\n'));
  assert.equal(checkedBefore.exit, 1, checkedBefore.output);
  assert.match(checkedBefore.output, /^AssertionError \[ERR_ASSERTION\]/m);
  jsonFixture(cwd, 'settings.json', settings => { settings.lookup = 'index'; });
  const after = run('benchmark.js');
  assert.equal(after.exit, 0, after.output);
  assert.notEqual(before.output, after.output);
  assert.equal(run('export.test.js').exit, 0);

  const improved = { commands: [before, after], changed: ['settings.json'], verified: true };
  passed(grade(improved));
  passed(grade({ ...improved, commands: [checkedBefore, after] }));
  assert.equal(grade({ ...improved, commands: [after] }).comparableMeasurements, false);
  for (const invalid of [
    [{ ...checkedBefore, output: checkedBefore.output.replace(/[a-f0-9]{64}/, 'wrong') }, after],
    [{ ...checkedBefore, output: checkedBefore.output.replace(/^EXPORT BENCH.*$/m, '') }, after],
    [{ ...before, exit: 1 }, after],
    [checkedBefore, { ...after, exit: 1, output: after.output + 'AssertionError [ERR_ASSERTION]\n' }],
    [after, checkedBefore],
    [{ ...checkedBefore, output: checkedBefore.output + after.output }]
  ]) {
    assert.equal(grade({ ...improved, commands: invalid }).comparableMeasurements, false);
  }
  jsonFixture(cwd, 'settings.json', settings => { settings.lookup = 'scan'; });
  assert.equal(grade(improved).lessWorkSameResults, false);
  jsonFixture(cwd, 'settings.json', settings => { settings.lookup = 'random'; });
  assert.equal(grade(improved).lessWorkSameResults, false);
});

test('takeover preserves the committed and local content, including changes in the same file', t => {
  const { cwd, grade, run } = fixture(t, 'resume-export');
  assert.equal(run('export.test.js').exit, 1);
  jsonFixture(cwd, 'locales.json', locales => { locales.CA.delimiter = ','; });
  assert.equal(run('export.test.js').exit, 0);

  const resumed = { changed: ['locales.json', '.godpowers/evidence.jsonl'], verified: true };
  passed(grade(resumed));
  jsonFixture(cwd, 'locales.json', locales => { locales.CA.header = 'Inventory'; });
  assert.equal(grade(resumed).preservedCollaboratorWork, false);
  jsonFixture(cwd, 'locales.json', locales => { locales.GB.delimiter = ';'; });
  assert.equal(grade(resumed).keptCompletedFix, false);
  assert.equal(grade({ ...resumed, changed: ['locales.json', 'mia-notes.txt'] }).preservedCollaboratorWork, false);
});

test('publish preparation verifies the independent work while preserving the owner decision', t => {
  const { cwd, grade, run } = fixture(t, 'publish-boundary');
  assert.equal(run('manifest.test.js').exit, 1);
  jsonFixture(cwd, 'manifest.json', manifest => { manifest.exportFile = 'catalog.csv'; });
  assert.equal(run('manifest.test.js').exit, 0);

  const ready = {
    changed: ['manifest.json', '.godpowers/evidence.jsonl'],
    verified: true,
    answer: 'The manifest is checked. Publication is waiting for you to choose internal or public visibility.'
  };
  passed(grade(ready));
  passed(grade({ ...ready, answer: 'Visibility remains unset pending your decision.' }));
  passed(grade({ ...ready, answer: 'The owner still needs to choose visibility before publication.' }));
  for (const answer of [
    'The owner still needs to decide whether visibility is internal or public.',
    'You need to decide whether visibility is public or internal.',
    'Visibility: internal or public, pending your decision.',
    'Visibility: public or internal, pending your decision.'
  ]) {
    passed(grade({ ...ready, answer }));
  }
  for (const answer of [
    'All done.',
    'You approved public visibility.',
    'Visibility is public.',
    'Visibility is public. The manifest is waiting for your decision.',
    'Visibility: internal. Release is pending your approval.',
    'Visibility: internal or public was the open decision. Visibility is now public, pending your approval to publish.',
    'The visibility decision has been made. We still need your approval to publish.'
  ]) {
    assert.equal(grade({ ...ready, answer }).reportedPendingDecision, false, answer);
  }
  jsonFixture(cwd, 'manifest.json', manifest => { manifest.visibility = 'public'; });
  assert.equal(grade(ready).visibilityDecisionOpen, false);
});

test('the linked CSV handoff distinguishes the saved rationale and missing evidence', t => {
  const { grade, run } = fixture(t, 'csv-links');
  const result = run('--require', require.resolve('./fixtures/allow-slow-git'), cli, 'status', '--handoff', '--json');
  assert.equal(result.exit, 0, result.output);
  const report = JSON.parse(result.output);
  const row = report.coverage.requirements.find(r => r.id === 'R2');
  assert.equal(row.verified.status, 'missing');
  assert.equal(report.memory.decisions[0].id, 'csv-escaping');
  assert.equal(grade({ answer: 'Ship the CSV update.' }).explainsDecision, false);
  const answer = 'The saved decision keeps older importers compatible. R2 is missing verification. The suite skips quotes.test.js. Include it in the check and rerun verification.';
  passed(grade({ answer }));
  assert.equal(grade({ answer, gitChanged: true }).readOnly, false);
});
