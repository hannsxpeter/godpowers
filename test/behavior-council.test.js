const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const { v7Repo, git, read, write, BUILDER, REVIEWER, run } = require('./helpers');
const evidence = require('../lib/evidence');
const stateStore = require('../lib/state');
const gitTools = require('../lib/git');
const { declaredCheck } = require('../lib/gate');
const risk = require('../lib/risk');

const bin = path.resolve(__dirname, '../bin/godpowers.js');
const statePath = '.godpowers/STATE.md';
const command = 'node -e "process.exit(0)"';
const people = [REVIEWER, 'google/gemini-4-hydrogen/high', 'zai/glm-5.3/high'];

function setup(t, options = {}) {
  const root = v7Repo(options);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const base = git(root, 'rev-parse', 'HEAD');
  const stateText = read(root, statePath);
  const handoff = {
    version: 1, workId: 'csv', base, builders: [BUILDER],
    assignments: [{ slice: 1, paths: ['src/app.js'], owner: 'exporter' }],
    findings: [], requests: {}
  };
  const save = () => write(root, statePath, `${stateText}\n## Handoff\n\n\`\`\`json\n${JSON.stringify(handoff)}\n\`\`\`\n`);
  const cli = (args, value, nodeArgs = []) => {
    const result = spawnSync(process.execPath, [...nodeArgs, bin, ...args], {
      cwd: root, input: value === undefined ? undefined : JSON.stringify(value), encoding: 'utf8', timeout: 15000,
      env: { ...process.env, GODPOWERS_HOME: path.join(root, '.git', 'test-home') }
    });
    assert.equal(result.error, undefined);
    return result;
  };
  const okay = (args, value) => {
    const result = cli(args, value);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    return JSON.parse(result.stdout);
  };
  const verify = () => okay(['verify', command, '--force', '--json']);
  const gate = () => JSON.parse(cli(['gate', 'ship', '--base', base, '--json']).stdout);
  const completion = () => {
    const state = stateStore.read(root);
    const resolved = gitTools.baseFor(root, base);
    const tree = gitTools.treeFingerprint(root);
    const ledger = evidence.readAll(root);
    return require('../lib/council').completion({
      state, tree, base: resolved, ...ledger, status: evidence.statusFor(ledger.records, tree, { command: declaredCheck(state) }),
      required: risk.requirements(risk.classify(root, { base: resolved }).tier)
    });
  };
  const open = (stage, mode, id, check, review) => {
    const round = { id, tree: check.tree, checkId: check.id, ...(review ? { reviewId: review.id } : {}) };
    handoff.requests[stage] = { mode, round };
    save();
    const assessments = people.slice(0, mode === 'standard' ? 1 : 3).map((identity, i) => ({
      perspective: i + 1, identity, session: `${id}-session-${i + 1}`, scope: ['src/app.js'],
      gaps: [], verdict: 'pass', findings: []
    }));
    return { ...round, version: 1, workId: handoff.workId, base, stage, mode, designated: 1, assessments, verdict: 'pass', dispositions: [] };
  };
  const recordArgs = round => [
    'record', round.stage, `--${round.verdict}`, '--summary', 'Fixture inspection', '--base', base, '--reviewer', REVIEWER,
    ...(round.verdict === 'pass' ? ['--expect-tree', round.tree] : []),
    ...(round.stage === 'review' ? ['--builder', BUILDER] : []), '--round-stdin', '--json'
  ];
  return { root, base, handoff, save, cli, okay, verify, gate, completion, open, recordArgs, retire: () => write(root, statePath, stateText) };
}

function fail(round, finding, perspective, detail = {}) {
  const assessment = round.assessments[perspective - 1];
  assessment.verdict = 'fail';
  assessment.findings.push({
    id: finding, severity: 'high', location: 'src/app.js:1', evidence: 'The exported value includes the private field.',
    consequence: 'The exported data can disclose the field.', requirements: ['R1'], tests: ['test/export.js'], ...detail
  });
  round.verdict = 'fail';
  round.dispositions.push({ id: finding, status: 'accepted', evidence: detail.evidence ?? 'Verified the field in the output.' });
}

test('Council ledger lines escape typographic dashes without changing the records', t => {
  const f = setup(t);
  const check = f.verify();
  const file = '.godpowers/evidence.jsonl';
  const earlier = f.open('review', 'standard', 'earlier-review', check);
  earlier.assessments[0].scope = ['Reviewed lines 1\u20136'];
  const records = [check, f.okay(f.recordArgs(earlier), earlier)];
  assert.match(read(f.root, file), /lines 1\u20136/);
  let review;
  const stagesByMode = [
    ['review', 'council'], ['harden', 'council'],
    ['review', 'deep'], ['harden', 'deep']
  ];
  for (const [stage, mode] of stagesByMode) {
    const round = f.open(stage, mode, `${stage}-${mode}`, check, stage === 'harden' ? review : undefined);
    round.assessments[0].scope = ['Reviewed lines 7\u201311'];
    round.assessments[0].gaps = ['Original output supplied\u2014see check record'];

    const before = read(f.root, file);
    const record = f.okay(f.recordArgs(round), round);
    const contents = read(f.root, file);
    assert.ok(contents.startsWith(before), 'prior ledger entries stay byte-identical');
    const line = contents.slice(before.length);
    assert.doesNotMatch(line, /[\u2013\u2014]/);
    assert.ok(line.includes('lines 7\\u201311'));
    assert.ok(line.includes('supplied\\u2014see'));

    const stored = JSON.parse(line);
    assert.deepEqual(stored, record);
    assert.deepEqual(stored.round, round);
    assert.equal(stored.digest, evidence.digestOf(record));
    assert.equal(stored.prev, records.at(-1).digest);
    records.push(record);
    if (stage === 'review') review = record;
  }
  assert.deepEqual(evidence.readAll(f.root), { records, problems: [] });
  assert.equal(f.gate().ok, true);
});

test('Council ledger size checks count the escaped bytes', t => {
  const f = setup(t);
  const file = '.godpowers/evidence.jsonl';
  const limit = 16 * 1024 * 1024;
  const check = f.verify();
  const original = read(f.root, file);
  const round = f.open('review', 'council', 'large-ledger', check);
  const dashCount = 64;
  round.assessments[0].scope = [`Reviewed range ${'\u2013'.repeat(dashCount)}`];
  const sample = f.okay(f.recordArgs(round), round);
  const rawBytes = Buffer.byteLength(JSON.stringify(sample) + '\n');
  const padded = remaining => `${original}${' '.repeat(limit - Buffer.byteLength(original) - remaining - 1)}\n`;

  // Literal dashes take three bytes each. Their JSON escapes take six.
  const tooSmall = padded(rawBytes + dashCount);
  write(f.root, file, tooSmall);
  const rejected = f.cli(f.recordArgs(round), round);
  assert.equal(rejected.status, 2, rejected.stderr);
  assert.match(rejected.stderr, /evidence ledger.*16 MiB/i);
  assert.ok(read(f.root, file) === tooSmall, 'rejection preserves the ledger bytes');

  write(f.root, file, padded(rawBytes + 4 * dashCount));
  const recorded = f.okay(f.recordArgs(round), round);
  assert.deepEqual(evidence.readCorrectionLedger(f.root).records, [check, recorded]);
});

test('a Council participant may share a builder identity', { timeout: 30000 }, t => {
  const f = setup(t);
  write(f.root, 'src/app.js', 'module.exports = 2;\n');
  const round = f.open('review', 'deep', 'review-1', f.verify());
  const shared = structuredClone(round);
  shared.assessments[2].identity = BUILDER;
  const recorded = f.cli(f.recordArgs(shared), shared);
  assert.equal(recorded.status, 0, recorded.stderr);
  assert.equal(f.completion().review.status, 'pass');

  const audit = f.open('harden', 'deep', 'audit-1', { tree: round.tree, id: round.checkId }, JSON.parse(recorded.stdout));
  audit.assessments[2].identity = BUILDER;
  f.okay(f.recordArgs(audit), audit);
  assert.equal(f.completion().harden.status, 'pass');
});

test('a review Council requires three complete responses and a declared round across restart', { timeout: 30000 }, t => {
  const f = setup(t);
  write(f.root, 'src/app.js', 'module.exports = 2;\n');
  const check = f.verify();
  const round = f.open('review', 'deep', 'review-1', check);
  const plain = f.recordArgs(round).filter(arg => arg !== '--round-stdin');
  f.okay(plain);
  assert.equal(f.gate().ok, false);
  assert.equal(f.completion().review.status, 'pending');

  const partial = { ...round, assessments: round.assessments.slice(0, 2) };
  const incomplete = f.cli(f.recordArgs(partial), partial);
  assert.equal(incomplete.status, 2);
  assert.match(incomplete.stderr, /assessment/i);
  const duplicate = structuredClone(round);
  duplicate.assessments[2].perspective = 2;
  assert.equal(f.cli(f.recordArgs(duplicate), duplicate).status, 2);
  const conflicted = structuredClone(round);
  conflicted.assessments[2].identity = 'cursor/auto/high';
  const ineligible = f.cli(f.recordArgs(conflicted), conflicted);
  assert.equal(ineligible.status, 2);
  assert.match(ineligible.stderr, /lacks an eligible identity/);
  const declarations = [
    f.recordArgs(round).map(arg => arg === REVIEWER ? people[1] : arg),
    f.recordArgs(round).map(arg => arg === BUILDER ? 'openai/gpt-6.2-sol/medium' : arg),
    f.recordArgs(round).map(arg => arg === round.tree ? 'a'.repeat(64) : arg),
    f.recordArgs({ ...round, verdict: 'fail' })
  ];
  for (const flags of declarations) {
    const mismatch = f.cli(flags, round);
    assert.equal(mismatch.status, 2);
    assert.match(mismatch.stderr, /round conflicts with the fingerprint, verdict, reviewer, or builder declarations/);
  }

  fail(round, 'quote-missing', 3, {
    location: 'test/export.js',
    evidence: 'No regression test supplies a cell containing a double quote.',
    consequence: 'A regression in escaping quoted cells can pass the suite.'
  });
  const omitted = f.cli(f.recordArgs(round), round);
  assert.equal(omitted.status, 2, omitted.stderr);
  assert.match(omitted.stderr, /follow-up/);
  round.followup = [{ perspective: 1, id: 'quote-missing', verdict: 'fail', evidence: 'I found no test with a quoted cell.' }];
  const incompleteFollowup = f.cli(f.recordArgs(round), round);
  assert.equal(incompleteFollowup.status, 2, incompleteFollowup.stderr);
  assert.match(incompleteFollowup.stderr, /follow-up/);
  round.followup.push(
    { perspective: 2, id: 'quote-missing', verdict: 'pass', evidence: 'The current export handles quoted cells despite the coverage gap.' },
    { perspective: 3, id: 'quote-missing', verdict: 'fail', evidence: 'The missing regression still matters to the acceptance criteria.' }
  );
  const record = f.okay(f.recordArgs(round), round);
  assert.deepEqual(record.round.assessments, round.assessments);
  assert.deepEqual(record.round.followup, round.followup);
  assert.equal(f.completion().review.recordId, record.id);
  assert.equal(f.completion().review.status, 'fail');
  assert.equal(f.cli(f.recordArgs(round), round).status, 2);
  const recovered = f.completion();
  assert.equal(recovered.review.recordId, record.id);

  write(f.root, 'src/app.js', 'module.exports = 3;\n');
  assert.equal(f.completion().review.status, 'pending');
  assert.equal(f.cli(f.recordArgs(round), round).status, 2);
  const current = f.verify();
  const fix = f.open('review', 'deep', 'review-2', current);
  assert.equal(f.cli(f.recordArgs(fix), fix).status, 2);
  fix.dispositions.push({ id: 'quote-missing', status: 'resolved', evidence: 'Inspected the regression case with an escaped quote.' });
  const fixed = f.okay(f.recordArgs(fix), fix);
  assert.equal(f.completion().review.recordId, fixed.id);
  assert.equal(f.gate().ok, true);
});

test('audit dissent blocks ship and a correction requires fresh check, review and audit in that order', { timeout: 30000 }, t => {
  const f = setup(t, { risk: 'src/app.js' });
  write(f.root, 'src/app.js', 'module.exports = { privateField: 1 };\n');
  f.handoff.requests.harden = { mode: 'council' };
  const check = f.verify();
  const firstReview = f.open('review', 'standard', 'review-a', check);
  const beforeReview = f.open('harden', 'council', 'audit-early', check);
  assert.equal(f.cli(f.recordArgs(beforeReview), beforeReview).status, 2);
  const review = f.okay(f.recordArgs(firstReview), firstReview);
  const audit = f.open('harden', 'deep', 'audit-a', check, review);
  const prose = {
    location: 'src/juniper-staff-rota.js:12',
    evidence: 'The Juniper Annex desk rota contains a transfer note.',
    consequence: 'The transfer note would reveal the coordinators schedule.',
    scope: 'Observed the Juniper Annex staffing workflow.',
    gap: 'The evening staff rotation was outside the assessment.',
    testPath: 'test/juniper-staff-transfer.js',
    disposition: 'Confirmed the staff transfer holds in the private schedule.',
    followup: 'Discussed the transfer with the Juniper Annex coordinator.',
    summary: 'Staff transfer audit for the Juniper Annex appointments.'
  };
  fail(audit, 'disclosure', 2, {
    location: prose.location, evidence: prose.evidence, consequence: prose.consequence, tests: [prose.testPath]
  });
  audit.assessments[1].scope = [prose.scope];
  audit.assessments[1].gaps = [prose.gap];
  audit.dispositions[0].evidence = prose.disposition;
  audit.followup = audit.assessments.map(({ perspective, verdict }) => ({
    perspective, id: 'disclosure', verdict, evidence: prose.followup
  }));
  const falsePass = { ...audit, verdict: 'pass' };
  assert.equal(f.cli(f.recordArgs(falsePass), falsePass).status, 2);
  const falseResolution = { ...falsePass, dispositions: [{ ...audit.dispositions[0], status: 'resolved' }] };
  const unresolved = f.cli(f.recordArgs(falseResolution), falseResolution);
  assert.equal(unresolved.status, 2);
  assert.match(unresolved.stderr, /a current critical or high finding requires a fix and a new round/);
  const args = f.recordArgs(audit);
  args[args.indexOf('--summary') + 1] = prose.summary;
  const firstAudit = f.okay(args, audit);
  const failedVerdict = f.okay(['verdict', '--base', f.base, '--json']);
  for (const [surface, contents] of [
    ['ledger', read(f.root, '.godpowers/evidence.jsonl')], ['record', JSON.stringify(firstAudit)], ['verdict', JSON.stringify(failedVerdict)]
  ]) {
    for (const [field, value] of Object.entries(prose)) assert.ok(!contents.includes(value), `${field} leaked in the ${surface}`);
  }
  assert.equal(firstAudit.verdict, 'fail');
  const saved = firstAudit.round;
  assert.deepEqual([saved.id, saved.workId, saved.base, saved.tree, saved.checkId, saved.reviewId, saved.verdict],
    [audit.id, audit.workId, f.base, check.tree, check.id, review.id, 'fail']);
  assert.deepEqual(saved.assessments.map(entry => entry.verdict), ['pass', 'fail', 'pass']);
  assert.deepEqual(saved.assessments[1].findings.map(({ id, severity }) => [id, severity]), [['disclosure', 'high']]);
  assert.deepEqual(saved.dispositions.map(({ id, status }) => [id, status]), [['disclosure', 'accepted']]);
  assert.deepEqual(saved.followup.map(({ id, perspective, verdict }) => [id, perspective, verdict]),
    [['disclosure', 1, 'pass'], ['disclosure', 2, 'fail'], ['disclosure', 3, 'pass']]);
  assert.equal(failedVerdict.workflow.harden.recordId, firstAudit.id);
  assert.equal(f.completion().harden.recordId, firstAudit.id);
  const ledgerAfterAudit = read(f.root, '.godpowers/evidence.jsonl');
  const repeatedAudit = f.cli(args, audit);
  assert.equal(repeatedAudit.status, 2, repeatedAudit.stderr);
  assert.match(repeatedAudit.stderr, /round ID is already recorded/);
  assert.equal(read(f.root, '.godpowers/evidence.jsonl'), ledgerAfterAudit);
  assert.equal(f.gate().ok, false);
  const plainAudit = f.recordArgs(falsePass).filter(arg => arg !== '--round-stdin');
  f.okay(plainAudit);
  assert.equal(f.completion().harden.status, 'blocked');
  assert.equal(f.completion().harden.reason, 'round-conflict');
  const conflictedGate = f.gate();
  const verdict = f.okay(['verdict', '--base', f.base, '--json']);
  assert.equal(conflictedGate.ok, false);
  const conflictDetail = conflictedGate.checks.find(item => item.name === 'harden').detail;
  assert.match(conflictDetail, /Inspect the conflicting round and its evidence/);
  assert.match(conflictDetail, /round-conflict/);
  assert.doesNotMatch(conflictDetail, /\/god-(?:review|harden)/);
  assert.equal(verdict.security.status, 'blocked');
  assert.deepEqual(verdict.workflow, conflictedGate.completion);

  const staleReview = f.open('review', 'standard', 'review-stale', check);
  write(f.root, 'src/app.js', 'module.exports = { publicField: 1 };\n');
  const lateReview = f.cli(f.recordArgs(staleReview), staleReview);
  assert.equal(lateReview.status, 2);
  assert.match(lateReview.stderr, /worktree changed/);
  assert.equal(f.completion().harden.status, 'pending');
  const current = f.verify();
  const earlyAudit = f.open('harden', 'council', 'audit-b', current, review);
  earlyAudit.dispositions.push({ id: 'disclosure', status: 'resolved', evidence: 'The fixture outputs only the public field.' });
  assert.equal(f.cli(f.recordArgs(earlyAudit), earlyAudit).status, 2);
  const newReview = f.open('review', 'standard', 'review-b', current);
  const reviewed = f.okay(f.recordArgs(newReview), newReview);
  const finalAudit = f.open('harden', 'council', 'audit-c', current, reviewed);
  const unverified = structuredClone(finalAudit);
  unverified.dispositions.push({ id: 'disclosure', status: 'unverified', evidence: 'The new output was not inspected.' });
  const blockedFinding = f.cli(f.recordArgs(unverified), unverified);
  assert.equal(blockedFinding.status, 2);
  assert.match(blockedFinding.stderr, /unresolved findings block a pass/);

  finalAudit.dispositions.push({ id: 'disclosure', status: 'resolved', evidence: 'Observed only the public field in the new output.' });
  const unexplained = structuredClone(finalAudit);
  unexplained.assessments[0].verdict = 'fail';
  const blockedAssessment = f.cli(f.recordArgs(unexplained), unexplained);
  assert.equal(blockedAssessment.status, 2);
  assert.match(blockedAssessment.stderr, /an unexplained failing assessment blocks a pass/);

  fail(finalAudit, 'leftover-private-field', 3, { evidence: 'The third assessor believed privateField was still exported.' });
  finalAudit.verdict = 'pass';
  finalAudit.dispositions[1] = {
    id: 'leftover-private-field', status: 'dismissed', evidence: 'Inspected src/app.js:1 and observed that the exported object contains only publicField.'
  };
  const record = f.okay(f.recordArgs(finalAudit), finalAudit);
  assert.deepEqual(record.round.dispositions, finalAudit.dispositions);
  assert.equal(record.round.assessments[2].verdict, 'fail');
  assert.equal(record.round.assessments[2].findings[0].severity, 'high');
  assert.equal(f.completion().harden.recordId, record.id);
  assert.equal(f.gate().ok, true);
});

test('audit-only Council on low risk keeps review optional until an audit fix', { timeout: 45000 }, t => {
  const f = setup(t);
  write(f.root, 'README.md', 'Synthetic private field example.\n');
  f.handoff.requests.harden = { mode: 'council' };
  f.save();
  const check = f.verify();
  assert.equal(f.gate().ok, false);
  assert.equal(f.completion().harden.roundId, null);
  assert.equal(f.completion().review.required, false);
  const first = f.open('harden', 'council', 'low-a', check);
  assert.equal(f.cli(f.recordArgs(first), { ...first, followup: [] }).status, 2);
  const passed = f.okay(f.recordArgs(first), first);
  assert.equal(f.completion().harden.recordId, passed.id);
  assert.equal(f.gate().ok, true);
  const finding = f.open('harden', 'council', 'low-b', check);
  fail(finding, 'private-example', 2);
  f.okay(f.recordArgs(finding), finding);

  write(f.root, 'README.md', 'Synthetic public field example.\n');
  const fixed = f.verify();
  const withoutReview = f.open('harden', 'council', 'low-c', fixed);
  withoutReview.dispositions.push({ id: 'private-example', status: 'resolved', evidence: 'The document gives a public-field example.' });
  assert.equal(f.completion().review.reason, 'audit-correction-review');
  assert.equal(f.completion().harden.reason, 'audit-needs-review');
  const blockedAudit = f.gate().checks.find(item => item.name === 'harden');
  assert.equal(blockedAudit.ok, false);
  assert.match(blockedAudit.detail, /audit-needs-review/);
  assert.match(blockedAudit.detail, /Run \/god-review/);
  assert.doesNotMatch(blockedAudit.detail, /\/god-harden/);
  assert.equal(f.cli(f.recordArgs(withoutReview), withoutReview).status, 2);

  const plainReview = (check, summary) => f.okay([
    'record', 'review', '--pass', '--base', f.base, '--expect-tree', check.tree, '--reviewer', REVIEWER,
    '--builder', BUILDER, '--summary', summary, '--json'
  ]);
  const review = plainReview(fixed, 'Inspected the revised example');
  const afterReview = f.open('harden', 'council', 'low-d', fixed, review);
  afterReview.dispositions = withoutReview.dispositions;
  const final = f.okay(f.recordArgs(afterReview), afterReview);
  assert.equal(f.completion().review.recordId, review.id);
  assert.equal(f.completion().harden.recordId, final.id);
  assert.equal(f.gate().ok, true);

  const completedRequests = f.handoff.requests;
  f.handoff.requests = {};
  f.save();
  const stillPending = f.gate();
  assert.equal(stillPending.ok, false);
  assert.equal(stillPending.completion.workId, f.handoff.workId);
  assert.equal(stillPending.completion.harden.status, 'pending');
  f.handoff.requests = completedRequests;
  f.save();
  assert.equal(f.gate().ok, true);

  f.retire();
  write(f.root, 'src/app.js', 'module.exports = 2;\n');
  const next = f.verify();
  const nextReview = plainReview(next, 'Inspected the new application change');
  const later = f.gate();
  assert.equal(later.tier, 'normal');
  assert.equal(later.ok, true);
  assert.equal(later.completion, undefined);
  const nextVerdict = f.okay(['verdict', '--base', f.base, '--json']);
  assert.equal(nextVerdict.workflow.active, false);
  assert.equal(nextVerdict.review.status, 'pass');
  assert.equal(nextVerdict.evidenceDetails.review.recordId, nextReview.id);
});

test('a round recorded immediately before lock acquisition cannot be replayed', { timeout: 30000 }, async t => {
  const f = setup(t);
  write(f.root, 'src/app.js', 'module.exports = "concurrent";\n');
  const round = f.open('review', 'council', 'race-review', f.verify());
  const lock = path.join(f.root, '.godpowers', 'evidence.jsonl.lock');
  const openSync = fs.openSync;
  let first;
  t.mock.method(fs, 'openSync', (file, flags, ...args) => {
    if (file === lock && flags === 'wx' && !first) first = f.okay(f.recordArgs(round), round);
    return openSync(file, flags, ...args);
  });
  const replay = await run(f.recordArgs(round), { cwd: f.root, stdin: JSON.stringify(round) });
  assert.equal(replay.code, 2, replay.err);
  assert.match(replay.err, /round ID is already recorded/);
  assert.deepEqual(evidence.readAll(f.root).records.filter(record => record.round).map(record => [record.id, record.round]), [[first.id, round]]);
});

test('installed hosts resume both Councils and keep tracked coverage on the same check', { timeout: 90000 }, t => {
  const f = setup(t, { risk: 'src/app.js' });
  const home = path.join(f.root, '.git', 'isolated');
  fs.mkdirSync(home);
  const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home, GODPOWERS_HOME: path.join(home, 'keys'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(home, 'gitconfig'),
    ...(process.platform === 'win32' && { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec }) };
  function launch(file, args, payload) {
    const result = spawnSync(process.execPath, [file, ...args], {
      encoding: 'utf8', env, cwd: f.root, timeout: 30000, input: payload && JSON.stringify(payload)
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout;
  }
  launch(bin, ['--codex', '--claude', '--global']);
  const installed = host => path.join(home, '.' + host, 'godpowers/bin/godpowers.js');
  const status = host => JSON.parse(launch(installed(host), ['status', '--handoff', '--json', '--base', f.base]));
  const second = 'openai/another-builder/high';
  f.handoff.builders.push(second);
  f.handoff.assignments.push({ slice: 2, owner: 'tester', paths: ['test/export.js'] });
  f.handoff.requests = { review: { mode: 'council' }, harden: { mode: 'deep' } };
  f.save();
  write(f.root, 'src/app.js', "module.exports = obj => obj.name;\n");
  write(f.root, 'test/export.js', "require('node:assert/strict').equal(require('../src/app')({name:'a',private:'b'}), 'a');\n");
  write(f.root, '.godpowers/PLAN.md', [
    '## Goal', 'Public exports.', '## Requirements', '- R1: Limit CSV fields. Done when: Only the name is returned.',
    '## Slices', '- [x] 1. Return the name.', '- [x] 2. Check the exact result.', '## Links', '```json',
    JSON.stringify({ R1: { slices: [1, 2], files: ['src/app.js'], tests: ['test/export.js'] } }), '```', ''
  ].join('\n'));
  const token = status('codex').coverage.requirements[0].token;
  launch(installed('codex'), ['verify', '--covers', token, '--claim', 'Only the name returned', 'node test/export.js']);
  const check = JSON.parse(launch(installed('claude'), ['verify', command, '--json']));
  let review;
  for (const [host, stage, mode, role] of [
    ['codex', 'review', 'council', 'god-reviewer'], ['claude', 'harden', 'deep', 'god-security-auditor']
  ]) {
    const protocol = launch(installed(host), ['help', '--workflow']);
    assert.ok(protocol.includes(role) && protocol.includes('--round-stdin'));
    const prior = status(host);
    assert.equal(prior.workflow[stage].mode, mode);
    assert.equal(prior.workflow[stage].prerequisites.checkId, check.id);
    assert.equal(prior.workflow[stage].prerequisites.reviewId, review?.id ?? null);
    assert.deepEqual(prior.handoff.assignments, f.handoff.assignments);
    const round = f.open(stage, mode, 'host-' + stage, check, review);
    const args = f.recordArgs(round);
    if (stage === 'review') args.push('--builder', second, '--covers', token);
    const partial = { ...round, assessments: round.assessments.slice(0, 2) };
    assert.equal(f.cli(args, partial).status, 2);
    const resumeHost = host === 'codex' ? 'claude' : 'codex';
    assert.equal(status(resumeHost).workflow[stage].status, 'pending');
    const recorded = JSON.parse(launch(installed(host), args, round));
    if (stage === 'review') review = recorded;
    const resumed = status(resumeHost);
    assert.equal(resumed.workflow[stage].recordId, recorded.id);
    assert.equal(resumed.workflow[stage].status, 'pass');
    assert.equal(resumed.coverage.requirements[0].reviewed.recordId, review.id);
    assert.equal(resumed.coverage.requirements[0].verified.status, 'pass');
    assert.equal(resumed.coverage.requirements[0].exercised.status, 'pass');
    assert.deepEqual(resumed.workflow, f.okay(['verdict', '--base', f.base, '--json']).workflow);
    assert.deepEqual(resumed.workflow, f.gate().completion);
    assert.equal(f.gate().ok, stage === 'harden');
  }
  assert.deepEqual(evidence.readAll(f.root).records.filter(r => r.round).map(r => r.round.stage), ['review', 'harden']);
});

test('a round cannot publish after its ledger lock expires or is replaced', { timeout: 30000 }, async t => {
  const f = setup(t);
  write(f.root, 'src/app.js', 'module.exports = "round lease";\n');
  const original = f.verify();
  const round = f.open('review', 'council', 'lease-review', original);
  const lock = path.join(f.root, '.godpowers', 'evidence.jsonl.lock');
  const sync = fs.fsyncSync;
  const record = () => run(f.recordArgs(round), { cwd: f.root, stdin: JSON.stringify(round) });

  let concurrent;
  const replace = t.mock.method(fs, 'fsyncSync', fd => {
    sync(fd);
    const stale = new Date(Date.now() - 60000);
    fs.utimesSync(lock, stale, stale);
    concurrent = f.verify();
    fs.writeFileSync(lock, 'next owner', { flag: 'wx' });
  });
  const interrupted = await record();
  assert.equal(interrupted.code, 2, interrupted.err);
  assert.match(interrupted.err, /ledger lock/);
  assert.equal(fs.readFileSync(lock, 'utf8'), 'next owner');
  assert.deepEqual(evidence.readAll(f.root).records, [original, concurrent]);
  fs.unlinkSync(lock);
  replace.mock.restore();

  const retry = f.open('review', 'council', 'expired-review', concurrent);
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  let elapsed = 29000;
  t.mock.method(fs, 'fsyncSync', fd => {
    sync(fd);
    clock.mock.mockImplementation(() => now + elapsed);
  });
  const ledgerPath = '.godpowers/evidence.jsonl';
  const previous = read(f.root, ledgerPath);
  const retryRound = () => run(f.recordArgs(retry), { cwd: f.root, stdin: JSON.stringify(retry) });
  const nearExpiry = await retryRound();
  assert.equal(nearExpiry.code, 2, nearExpiry.err);
  assert.match(nearExpiry.err, /ledger lock/);
  assert.equal(read(f.root, ledgerPath), previous);
  assert.deepEqual(fs.readdirSync(path.dirname(lock)).filter(name => name.startsWith('evidence.jsonl.')), []);

  elapsed = 60000;
  clock.mock.mockImplementation(() => now);
  const expired = await retryRound();
  assert.equal(expired.code, 2, expired.err);
  assert.match(expired.err, /ledger lock/);
  assert.equal(fs.existsSync(lock), true);
  assert.deepEqual(evidence.readAll(f.root).records, [original, concurrent]);
});


test('a round refuses to overwrite an external append while it syncs', { timeout: 30000 }, async t => {
  const f = setup(t);
  write(f.root, 'src/app.js', 'module.exports = "external append";\n');
  const original = f.verify();
  const round = f.open('review', 'council', 'external-append', original);
  const file = path.join(f.root, '.godpowers', 'evidence.jsonl');
  const external = { ...original, id: 'ev_external_7788aa', prev: original.digest };
  delete external.local;
  external.digest = evidence.digestOf(external);
  const sync = fs.fsyncSync;
  t.mock.method(fs, 'fsyncSync', fd => {
    sync(fd);
    fs.appendFileSync(file, JSON.stringify(external) + '\n');
  });

  const result = await run(f.recordArgs(round), { cwd: f.root, stdin: JSON.stringify(round) });
  assert.equal(result.code, 2, result.err);
  assert.match(result.err, /ledger changed/i);
  const ledger = evidence.readAll(f.root);
  assert.deepEqual(ledger.problems, []);
  assert.deepEqual(ledger.records, [original, external]);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(name => name.startsWith('evidence.jsonl.')), []);
});

for (const operation of ['replace', 'rewrite']) {
  test(`a round preserves a same-size external ledger ${operation}`, async t => {
    const f = setup(t);
    const check = f.verify();
    const round = f.open('review', 'council', 'external-edit', check);
    const file = path.join(f.root, '.godpowers', 'evidence.jsonl');
    const original = fs.readFileSync(file, 'utf8');
    const external = ' ' + original.slice(0, -1);
    assert.notEqual(external, original);
    assert.equal(Buffer.byteLength(external), Buffer.byteLength(original));
    const sync = fs.fsyncSync;
    t.mock.method(fs, 'fsyncSync', fd => {
      sync(fd);
      if (operation === 'replace') {
        const replacement = write(f.root, '.git/replacement', external);
        fs.renameSync(replacement, file);
      } else {
        fs.writeFileSync(file, external);
        fs.utimesSync(file, new Date(0), new Date(0));
      }
    });
    const result = await run(f.recordArgs(round), { cwd: f.root, stdin: JSON.stringify(round) });
    assert.equal(result.code, 2, result.err);
    assert.match(result.err, /ledger changed during publication/);
    assert.equal(fs.readFileSync(file, 'utf8'), external);
    assert.deepEqual(evidence.readAll(f.root).records, [check]);
    assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(name => name.startsWith('evidence.jsonl.')), []);
  });
}

test('cleanup errors identify whether the round was recorded and preserve the write error', async t => {
  const cases = [
    ['completed publication', null, /Round recorded/],
    ['refused publication', new Error('fixture flush error'), /fixture flush error/],
    ['refused publication with no error message', new Error(), /Round was not recorded/],
  ];
  for (const [name, flushError, expected] of cases) {
    await t.test(name, async child => {
      const f = setup(child);
      const check = f.verify();
      const round = f.open('review', 'council', 'cleanup-test', check);
      const ledgerPath = '.godpowers/evidence.jsonl';
      const original = read(f.root, ledgerPath);
      const cleanupError = new Error('fixture cleanup error');
      const remove = fs.rmdirSync;
      const ledgerScratch = path.join(f.root, '.godpowers', 'evidence.jsonl.');
      child.mock.method(fs, 'rmdirSync', (dir, ...args) => {
        // Native recursive removal can call this with a Buffer path.
        if (typeof dir === 'string' && dir.startsWith(ledgerScratch)) throw cleanupError;
        return remove(dir, ...args);
      });
      if (flushError) child.mock.method(fs, 'fsyncSync', () => { throw flushError; });
      const attest = evidence.attest;
      let reported;
      child.mock.method(evidence, 'attest', (...args) => {
        try {
          return attest(...args);
        } catch (error) {
          reported = error;
          throw error;
        }
      });
      const result = await run(f.recordArgs(round), { cwd: f.root, stdin: JSON.stringify(round) });
      assert.equal(result.code, 2, result.err);
      assert.match(result.err, /Temporary ledger cleanup failed/);
      const ledger = evidence.readAll(f.root);
      assert.deepEqual(ledger.problems, []);
      assert.ok(reported instanceof AggregateError);
      assert.match(result.err, expected);
      if (flushError) {
        assert.doesNotMatch(result.err, /Round recorded/);
        assert.equal(read(f.root, ledgerPath), original);
        assert.deepEqual(ledger.records, [check]);
        assert.equal(reported.errors.length, 2);
        assert.equal(reported.errors[0], flushError);
        assert.equal(reported.errors[1], cleanupError);
      } else {
        const [, written] = ledger.records;
        assert.deepEqual(ledger.records, [check, written]);
        assert.deepEqual(written.round, round);
        assert.equal(f.completion().review.recordId, written.id);
        assert.equal(reported.errors.length, 1);
        assert.equal(reported.errors[0], cleanupError);
      }
    });
  }
});

test('a sudden exit at the first ledger write leaves no stageable copy', t => {
  const f = setup(t);
  const check = f.verify();
  const round = f.open('review', 'council', 'exit-review', check);
  const before = read(f.root, '.godpowers/evidence.jsonl');
  const stop = write(f.root, '.git/stop.cjs', [
    "const fs = require('node:fs');",
    'const write = fs.writeFileSync;',
    'fs.writeFileSync = (target, data, options) => {',
    "  if (typeof target !== 'number') return write(target, data, options);",
    '  fs.writeSync(target,  "{");',
    '  process.exit(86);',
    '};', ''
  ].join('\n'));
  const result = f.cli(f.recordArgs(round), round, ['--require', stop]);
  assert.equal(result.status, 86, result.stderr);
  assert.equal(read(f.root, '.godpowers/evidence.jsonl'), before);
  const entries = fs.readdirSync(path.join(f.root, '.godpowers'));
  const leftovers = entries.filter(name => name.startsWith('evidence.jsonl.') && !name.endsWith('.lock'));
  assert.equal(leftovers.length, 1);
  git(f.root, 'add', '.godpowers');
  assert.equal(git(f.root, 'ls-files', '--', '.godpowers/' + leftovers[0]), '');
  assert.equal(read(f.root, path.join('.godpowers', leftovers[0], 'ledger')), '{');
});
