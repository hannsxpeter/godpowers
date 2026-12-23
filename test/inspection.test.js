const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { v7Repo, run, write, git, read, allowSlowSpawns, BUILDER } = require('./helpers');
const evidence = require('../lib/evidence');
const gitTools = require('../lib/git');

test.beforeEach(allowSlowSpawns);

function fixture(t) {
  const root = v7Repo({ stage: 'done' });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const base = git(root, 'rev-parse', 'HEAD');
  async function inspect(...args) {
    const result = await run([...args, '--base', base, '--json'], { cwd: root });
    assert.equal(result.code, 0, result.err || result.out);
    return JSON.parse(result.out);
  }
  return { root, base, inspect };
}

test('a legacy pass without builder identities stays ineligible across handoff, verdict and ship', async t => {
  const { root, base, inspect } = fixture(t);
  write(root, 'src/app.js', 'revision A');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'new code with older project notes');
  const check = await run(['verify', 'node -e "process.exit(0)"'], { cwd: root });
  assert.equal(check.code, 0, check.err);
  const empty = await inspect('status', '--handoff');
  assert.equal(empty.evidenceDetails.review.code, 'absent');
  const legacy = evidence.append(root, { kind: 'review', tree: gitTools.treeFingerprint(root),
    verdict: 'pass', reviewer: 'provider/model/high', summary: 'private findings' });
  const before = git(root, 'write-tree');
  const info = await inspect('status', '--handoff');
  assert.match(info.outcome.reason, /predates HEAD/);
  const verdict = await inspect('verdict');
  assert.equal(verdict.review.status, 'none');
  assert.deepEqual(info.evidenceDetails, verdict.evidenceDetails);
  assert.equal(info.evidenceDetails.review.code, 'ineligible');
  assert.equal(info.evidenceDetails.review.recordId, legacy.id);
  assert.match(info.evidenceDetails.review.reason, /builder identities/);
  assert.doesNotMatch(JSON.stringify(info), /private findings/);
  assert.equal(git(root, 'write-tree'), before);
  assert.notEqual((await run(['gate', 'ship', '--base', base], { cwd: root })).code, 0);
  const state = '.godpowers/STATE.md';
  write(root, state, read(root, state).replace('Ship a demo.', 'Confirm delivery.'));
  git(root, 'add', state);
  git(root, 'commit', '-qm', 'reconcile project notes');
  assert.match((await inspect('status', '--handoff')).outcome.nextAction, /god-review/);
  write(root, 'src/app.js', 'revision B');
  const dirty = await inspect('status', '--handoff');
  assert.equal(dirty.evidenceDetails.check.code, 'stale');
  assert.equal(dirty.evidenceDetails.review.code, 'stale');
  assert.equal(dirty.outcome.status, 'unknown');
  fs.appendFileSync(root + '/.godpowers/evidence.jsonl', 'broken\n');
  assert.equal((await inspect('verdict')).evidenceDetails.check.code, 'unreadable');
});

test('a requested Council survives restart on a low risk change and preserves ownership', async t => {
  const { root, base, inspect } = fixture(t);
  const state = '.godpowers/STATE.md';
  const data = { version: 1, workId: 'export', base, builders: [BUILDER], findings: ['F1'],
    assignments: [{ slice: 1, owner: 'original', paths: ['docs/export.md'] }], requests: { harden: { mode: 'council' } } };
  write(root, state, read(root, state) + '\n## Handoff\n```json\n' + JSON.stringify(data) + '\n```\n');
  git(root, 'add', state);
  git(root, 'commit', '-qm', 'audit requested');
  const result = await run(['verify', 'node -e "process.exit(0)"'], { cwd: root });
  assert.equal(result.code, 0, result.err);
  const info = await inspect('status', '--handoff');
  assert.equal(info.outcome.status, 'blocked');
  assert.match(info.outcome.nextAction, /god-harden --council/);
  const resumed = await run(['status', '--handoff', '--json'], { cwd: root });
  const withoutBase = JSON.parse(resumed.out);
  assert.equal(withoutBase.workflow.reason, 'handoff-base');
  assert.ok(withoutBase.outcome.nextAction.includes('--base ' + base));
  assert.equal(withoutBase.handoff.base, base);
  const blocked = await run(['gate', 'ship', '--json'], { cwd: root });
  assert.notEqual(blocked.code, 0);
  const gate = JSON.parse(blocked.out);
  assert.deepEqual(gate.completion, withoutBase.workflow);
  assert.doesNotMatch(blocked.out, /run \/god-(?:review|harden)/i);
  assert.ok(gate.checks.find(item => item.name === 'handoff').detail.includes(withoutBase.outcome.nextAction));
  assert.equal(info.handoff.assignments[0].owner, 'original');
  assert.equal(info.workflow.harden.prerequisites.checkId, info.evidenceDetails.check.recordId);
  const verdict = await inspect('verdict');
  assert.deepEqual(verdict.workflow, info.workflow);
  assert.equal(verdict.security.required, true);
  for (const args of [['status', '--handoff'], ['verdict']]) {
    const display = await run([...args, '--base', base], { cwd: root });
    assert.equal(display.code, 0, display.err);
    assert.match(display.out, /harden council pending/);
    const other = await run([...args, '--base', 'HEAD'], { cwd: root });
    assert.match(other.out, /Workflow blocked .*handoff-base.*--base/);
  }
  assert.notEqual((await run(['gate', 'ship', '--base', base], { cwd: root })).code, 0);
  fs.appendFileSync(root + '/.godpowers/evidence.jsonl', 'broken\n');
  const damaged = await run(['verdict', '--base', base], { cwd: root });
  assert.match(damaged.out, /ledger-invalid.*lint/);
  const repair = await run(['gate', 'ship', '--base', base], { cwd: root });
  assert.notEqual(repair.code, 0);
  assert.match(repair.out, /lint.*ledger-invalid/);
  assert.doesNotMatch(repair.out, /run \/god-(?:review|harden)/i);
});

test('tracked failures call for a fix before another round', () => {
  const { pendingStage } = require('../lib/inspection');
  const pending = { mode: 'deep', status: 'pending', prerequisites: { checkId: null } };
  const failed = { mode: 'deep', status: 'fail', reason: 'round-failed' };
  for (const [review, harden] of [[pending, failed], [failed, pending]]) {
    const result = pendingStage({ active: true, review, harden });
    assert.equal(result.reason, 'round-failed');
    assert.match(result.action, /Fix the findings and verify/);
  }
});

test('inspection validates proposed paths and reuses the ledger and current snapshot', async t => {
  const { root, inspect } = fixture(t);
  const snapshots = t.mock.method(gitTools, 'snapshot');
  const ledgers = t.mock.method(evidence, 'readAll');
  const info = await inspect('status', '--handoff', '--proposed-path', 'src/app.js', '--proposed-path', 'test/app.js');
  assert.equal(snapshots.mock.callCount(), 1);
  assert.equal(ledgers.mock.callCount(), 1);
  assert.equal(info.coverage.available, false);
  assert.match(JSON.stringify(info.impact.proposed), /test\/app.js/);
  assert.match(JSON.stringify(info.impact.proposed), /src\/app.js/);
  for (const args of [['status'], ['status', '--handoff', '--proposed-path', '../etc'], ['init'], ['verdict']]) {
    const refusal = await run([...args, '--proposed-path', 'app.js'], { cwd: root });
    assert.equal(refusal.code, 2);
  }
});

test('handoff and round declarations reject conflicting duplicate keys before taking action', async t => {
  const { root } = fixture(t);
  const state = '.godpowers/STATE.md';
  const text = read(root, state);
  const value = JSON.stringify({ version: 1, workId: 'export', base: git(root, 'rev-parse', 'HEAD'),
    builders: [BUILDER], findings: [], assignments: [], requests: {} });
  const conflict = value.replace('"requests":{}', '"requests":{"review":{"mode":"council"}},"requests":{}');
  write(root, state, text + '\n## Handoff\n```json\n' + conflict + '\n```\n');
  assert.equal(require('../lib/state').read(root).handoff.value, null);
  const result = await run(['record', 'review', '--fail', '--summary', 'Fixture', '--round-stdin', '--base', git(root, 'rev-parse', 'HEAD')],
    { cwd: root, stdin: '{"mode":"council","mode":"standard"}' });
  assert.equal(result.code, 2);
  assert.match(result.err, /duplicate/i);
});

test('risk and impact share one change listing, including when it is unreadable', async t => {
  const { root, inspect } = fixture(t);
  write(root, 'lib/changed.js', '1');
  const changed = t.mock.method(gitTools, 'changedSince');
  const current = await inspect('status', '--handoff');
  assert.equal(current.tier, 'normal');
  assert.equal(current.impact.actual[0].path, 'lib/changed.js');
  assert.equal(changed.mock.callCount(), 1);
  changed.mock.mockImplementation(() => { throw new Error('unavailable'); });
  const missing = await inspect('status', '--handoff');
  assert.equal(missing.tier, 'high');
  assert.equal(missing.impact.actual, null);
  assert.equal(changed.mock.callCount(), 2);
});

test('an unreadable ledger gives an unverified handoff, verdict and gate without reading outside the project', async t => {
  const { root, inspect, base } = fixture(t);
  const ledger = root + '/.godpowers/evidence.jsonl';
  fs.unlinkSync(ledger);
  fs.mkdirSync(ledger);
  const handoff = await inspect('status', '--handoff');
  assert.equal(handoff.evidence.current.check, 'unknown');
  assert.equal(handoff.evidenceDetails.check.code, 'unreadable');
  assert.equal((await inspect('verdict')).check.status, 'unknown');
  const gate = await run(['gate', 'ship', '--base', base, '--json'], { cwd: root });
  assert.equal(JSON.parse(gate.out).ok, false);
});

test('an ordinary pass cannot stand in for a requested Council in verdict or ship', async t => {
  const { root, base, inspect } = fixture(t);
  const state = '.godpowers/STATE.md';
  const data = { version: 1, workId: 'audit', base, builders: [BUILDER], findings: [],
    assignments: [{ slice: 1, owner: 'original', paths: ['docs/export.md'] }],
    requests: { review: { mode: 'council' }, harden: { mode: 'deep' } } };
  const original = read(root, state);
  const save = () => write(root, state, original + '\n## Handoff\n```json\n' + JSON.stringify(data) + '\n```\n');
  const tree = gitTools.treeFingerprint(root);
  const { agentRoles } = require('./helpers');
  const check = await run(['verify', 'node -e "process.exit(0)"'], { cwd: root });
  assert.equal(check.code, 0, check.err);
  for (const kind of ['review', 'harden']) {
    evidence.attest(root, kind, { expectTree: tree, pass: true, summary: 'Ordinary inspection', ...agentRoles(kind) });
  }
  const ordinary = await inspect('verdict');
  assert.equal(ordinary.review.status, 'pass');
  assert.equal(ordinary.security.status, 'pass');
  save();
  for (const reason of ['round-pending', 'round-prerequisites']) {
    const verdict = await inspect('verdict');
    assert.equal(verdict.workflow.review.reason, reason);
    assert.equal(verdict.review.status, 'pending');
    assert.equal(verdict.security.status, 'pending');
    const display = await run(['verdict', '--base', base], { cwd: root });
    assert.doesNotMatch(display.out, /(Review|Security): passed/);
    assert.notEqual((await run(['gate', 'ship', '--base', base], { cwd: root })).code, 0);
    data.requests.review.round = { id: 'old', tree, checkId: 'ev_deadbeef_aaaaaa' };
    save();
  }
  data.base = '0'.repeat(40);
  save();
  const blocked = await inspect('verdict');
  assert.equal(blocked.review.status, 'blocked');
  assert.equal(blocked.security.status, 'blocked');
});

test('lint and shipping reject the same oversized ledger and explain recovery', async t => {
  const { root, base, inspect } = fixture(t);
  write(root, '.godpowers/evidence.jsonl', ' '.repeat(16 * 1024 * 1024 + 1));
  const result = await run(['lint'], { cwd: root });
  assert.notEqual(result.code, 0);
  assert.match(result.out, /16 MiB.*archive/i);
  assert.equal((await inspect('verdict')).check.status, 'unknown');
  assert.equal((await inspect('status', '--handoff')).evidenceDetails.check.code, 'unreadable');
  assert.notEqual((await run(['gate', 'ship', '--base', base], { cwd: root })).code, 0);
});
