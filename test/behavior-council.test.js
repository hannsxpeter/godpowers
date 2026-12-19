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
  const cli = (args, value) => {
    const result = spawnSync(process.execPath, [bin, ...args], {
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
  return { root, base, handoff, save, cli, okay, verify, gate, completion, open, recordArgs };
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
  conflicted.assessments[2].identity = BUILDER;
  assert.equal(f.cli(f.recordArgs(conflicted), conflicted).status, 2);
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
  const audit = f.open('harden', 'council', 'audit-a', check, review);
  fail(audit, 'disclosure', 2);
  const falsePass = { ...audit, verdict: 'pass' };
  assert.equal(f.cli(f.recordArgs(falsePass), falsePass).status, 2);
  const falseResolution = { ...falsePass, dispositions: [{ ...audit.dispositions[0], status: 'resolved' }] };
  const unresolved = f.cli(f.recordArgs(falseResolution), falseResolution);
  assert.equal(unresolved.status, 2);
  assert.match(unresolved.stderr, /a current critical or high finding requires a fix and a new round/);
  const firstAudit = f.okay(f.recordArgs(audit), audit);
  assert.equal(f.completion().harden.recordId, firstAudit.id);
  assert.equal(f.gate().ok, false);
  const plainAudit = f.recordArgs(falsePass).filter(arg => arg !== '--round-stdin');
  f.okay(plainAudit);
  assert.equal(f.completion().harden.status, 'blocked');
  assert.equal(f.completion().harden.reason, 'round-conflict');
  assert.equal(f.gate().ok, false);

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
  finalAudit.dispositions.push({ id: 'disclosure', status: 'resolved', evidence: 'Observed only the public field in the new output.' });
  const record = f.okay(f.recordArgs(finalAudit), finalAudit);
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
  assert.equal(f.cli(f.recordArgs(withoutReview), withoutReview).status, 2);

  const review = f.okay([
    'record', 'review', '--pass', '--base', f.base, '--expect-tree', fixed.tree, '--reviewer', REVIEWER,
    '--builder', BUILDER, '--summary', 'Inspected the revised example', '--json'
  ]);
  const afterReview = f.open('harden', 'council', 'low-d', fixed, review);
  afterReview.dispositions = withoutReview.dispositions;
  const final = f.okay(f.recordArgs(afterReview), afterReview);
  assert.equal(f.completion().review.recordId, review.id);
  assert.equal(f.completion().harden.recordId, final.id);
  assert.equal(f.gate().ok, true);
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
  t.mock.method(fs, 'fsyncSync', fd => {
    sync(fd);
    clock.mock.mockImplementation(() => now + 60000);
  });
  const expired = await run(f.recordArgs(retry), { cwd: f.root, stdin: JSON.stringify(retry) });
  assert.equal(expired.code, 2, expired.err);
  assert.match(expired.err, /ledger lock/);
  assert.equal(fs.existsSync(lock), true);
  assert.deepEqual(evidence.readAll(f.root).records, [original, concurrent]);
});
