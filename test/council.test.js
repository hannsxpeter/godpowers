const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const { BUILDER, REVIEWER, stateText, tempDir, write } = require('./helpers');
const state = require('../lib/state');

const base = 'a'.repeat(40);
const tree = 'b'.repeat(64);
const checkId = 'ev_check_000001';
const reviewId = 'ev_review_000001';
const fixture = {
  version: 1,
  workId: 'csv',
  base,
  builders: [BUILDER],
  assignments: [{ slice: 1, paths: ['src/app.js'], owner: 'build-csv' }],
  findings: ['quoted-csv'],
  requests: {
    review: { mode: 'deep', round: { id: 'review-1', tree, checkId } },
    harden: { mode: 'council', round: { id: 'audit-1', tree, checkId, reviewId } }
  }
};

function handoffText(value) {
  return `\n## Handoff\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\`\n`;
}

test('handoff opts in with independent requests and owns paths and open findings', () => {
  assert.deepEqual(state.parse(stateText()).handoff, { value: null, diagnostics: [] });
  const text = stateText() + handoffText(fixture);
  for (const source of [text, text.replaceAll('\n', '\r\n')]) {
    const parsed = state.parse(source);
    assert.deepEqual(parsed.handoff, { value: fixture, diagnostics: [] });
    assert.deepEqual(state.validate(parsed), []);
  }
});

test('legacy prose under Handoff keeps the project opted out', () => {
  const parsed = state.parse(stateText() + '\n## Handoff\nReview the checklist tomorrow.\n');
  assert.deepEqual(parsed.handoff, { value: null, diagnostics: [] });
  assert.deepEqual(state.validate(parsed), []);
});

test('malformed handoff data gives an error and exposes no untrusted content', () => {
  for (const value of [
    { ...fixture, version: 2 },
    { ...fixture, workId: [] },
    { ...fixture, base: 'HEAD' },
    { ...fixture, builders: ['unknown/model/high'] },
    { ...fixture, builders: [REVIEWER, REVIEWER] },
    { ...fixture, assignments: [{ ...fixture.assignments[0], paths: ['../outside'] }] },
    { ...fixture, assignments: [fixture.assignments[0], { ...fixture.assignments[0], slice: 2 }] },
    { ...fixture, findings: ['quoted-csv', 'quoted-csv'] },
    { ...fixture, requests: { review: { mode: 'guess' } } },
    { ...fixture, requests: { audit: { mode: 'standard' } } },
    { ...fixture, requests: { harden: { mode: 'council', round: { id: 'audit-1', tree, checkId, reviewId: null } } } },
    { ...fixture, requests: { review: { mode: 'council', round: { ...fixture.requests.review.round, reviewId } } } }
  ]) {
    const parsed = state.parse(stateText() + handoffText(value));
    assert.equal(parsed.handoff.value, null);
    assert.ok(state.validate(parsed).some(d => d.severity === 'error' && d.message.includes('Handoff')));
  }
  for (const extra of [
    '\n## Handoff\n```json\n{unclosed\n```\n', handoffText(fixture) + handoffText(fixture), handoffText(null),
    '\n## Handoff\nReview tomorrow.\n' + handoffText(fixture).replace('```json', '  ```json'),
    handoffText(fixture).replace('## Handoff', '## Handoff\nAn unexpected note.'),
    '\n## Handoff\n' + JSON.stringify(fixture)
  ]) {
    assert.equal(state.parse(stateText() + extra).handoff.value, null, extra);
    assert.ok(state.parse(stateText() + extra).handoff.diagnostics.length);
  }
});

test('alternate fences and duplicate structured headings fail closed', () => {
  const payload = JSON.stringify(fixture);
  for (const [opener, closer] of [
    ['```JSON', '```'], ['~~~json', '~~~'], ['```', '```'], ['````json', '````'], ['~~~~', '~~~~']
  ]) {
    const parsed = state.parse(stateText() + `\n## Handoff\n  ${opener}\n${payload}\n  ${closer}\n`);
    assert.equal(parsed.handoff.value, null);
    assert.match(parsed.handoff.diagnostics[0], /fenced JSON object/, opener);
    assert.ok(state.validate(parsed).some(d => d.severity === 'error' && d.message.includes('Handoff')));
  }
  for (const structured of [handoffText(fixture), `\n## Handoff\n  ~~~json\n${payload}\n  ~~~\n`, `\n## Handoff\n${payload}\n`]) {
    const parsed = state.parse(stateText() + '\n## Handoff\nReview the checklist.\n' + structured);
    assert.equal(parsed.handoff.value, null);
    assert.match(parsed.handoff.diagnostics[0], /heading may appear only once/);
  }
});

test('the ledger validates stored round prerequisites, duplicate IDs, and participant declarations', t => {
  const { readAll, digestOf, commandIdentity } = require('../lib/evidence');
  const root = tempDir('gp-council-ledger-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const check = { kind: 'verify', id: checkId, fp: 1, time: 'then', tree, exit: 0, ok: true, cmd: commandIdentity('node --test') };
  const round = {
    version: 1, id: 'round-a', workId: 'csv', base, tree, stage: 'review', mode: 'standard',
    checkId, designated: 1, verdict: 'pass', dispositions: [],
    assessments: [{ perspective: 1, session: 'mock-1', identity: REVIEWER, scope: ['src/app.js'], gaps: [], verdict: 'pass', findings: [] }]
  };
  const attestation = {
    kind: 'review', id: reviewId, fp: 1, time: 'then', tree, verdict: 'pass', roleVersion: 1,
    reviewer: REVIEWER, builders: [BUILDER], roundBuilders: [BUILDER], round
  };
  const inspect = rows => {
    let prev = null;
    const records = rows.map(row => {
      const record = { prev, ...row };
      prev = record.digest = digestOf(record);
      return JSON.stringify(record);
    });
    write(root, '.godpowers/evidence.jsonl', records.join('\n') + '\n');
    return readAll(root);
  };
  const audit = {
    kind: 'harden', id: 'ev_audit_000001', fp: 1, time: 'then', tree, verdict: 'pass', roleVersion: 1,
    reviewer: REVIEWER, roundBuilders: [BUILDER], round: { ...round, id: 'round-b', stage: 'harden', reviewId }
  };
  const first = inspect([check, attestation, audit]);
  assert.deepEqual(first.problems, []);
  assert.deepEqual(first.records.map(record => record.id), [check.id, attestation.id, audit.id]);
  const [retainedCheck, retainedReview, retainedAudit] = first.records;
  for (const [rows, missing, reason] of [
    [[retainedReview], retainedReview, /check reference/],
    [[retainedCheck, retainedAudit], retainedAudit, /review reference/]
  ]) {
    const archived = inspect(rows);
    assert.match(archived.problems.find(problem => problem.severity === 'error')?.message, reason);
    assert.ok(!archived.records.some(record => record.id === missing.id));
  }
  // Git's union driver keeps both branches' records, including their original prev links.
  const otherCheck = { ...check, id: 'ev_check_000002', tree: 'c'.repeat(64), prev: null };
  const other = {
    ...attestation, id: 'ev_review_000002', tree: otherCheck.tree,
    round: { ...round, workId: 'tsv', tree: otherCheck.tree, checkId: otherCheck.id }
  };
  const merged = inspect([check, attestation, otherCheck, other]);
  assert.deepEqual(merged.problems.map(problem => [problem.line, problem.severity]), [[3, 'warning']]);
  assert.deepEqual(merged.records.filter(record => record.round).map(record => [record.id, record.round]), [
    [attestation.id, round], [other.id, other.round]
  ]);

  const { completion, submissionProblem } = require('../lib/council');
  const { statusFor } = require('../lib/evidence');
  const value = { ...fixture, requests: { review: { mode: 'standard', round: { id: round.id, tree, checkId } } } };
  const context = {
    ...merged, tree, state: { handoff: { value, diagnostics: [] } }, base: { sha: base },
    status: statusFor(merged.records, tree), required: { review: true, harden: false }
  };
  assert.equal(completion(context).review.recordId, attestation.id);
  const incoming = { ...round, workId: 'new-task' };
  const newContext = { ...context, state: { handoff: { value: { ...value, workId: incoming.workId }, diagnostics: [] } } };
  assert.equal(submissionProblem(incoming, newContext, completion(newContext)), null);

  for (const [override, reason] of [
    [{ tree: null }, 'tree-unavailable'],
    [{ base: { sha: 'd'.repeat(40) } }, 'handoff-base'],
    [{ problems: [{ severity: 'error' }] }, 'ledger-invalid']
  ]) {
    const blocked = completion({ ...context, ...override });
    assert.equal(blocked.reason, reason);
    assert.equal(Object.hasOwn(blocked, 'savedBase'), reason === 'handoff-base');
    if (reason === 'handoff-base') assert.equal(blocked.savedBase, base);
    assert.equal(blocked.review.status, 'blocked');
  }
  const differentBuilders = { ...value, builders: ['openai/gpt-6.2-sol/medium'] };
  const conflict = completion({ ...context, state: { handoff: { value: differentBuilders, diagnostics: [] } } });
  assert.equal(conflict.review.reason, 'round-conflict');
  assert.equal(conflict.review.status, 'blocked');

  const dismissed = { id: 'false-alarm', status: 'dismissed', evidence: 'Observed the unchanged public output.' };
  for (const dispositions of [[{ ...dismissed, status: 'fixed' }], [dismissed, dismissed]]) {
    const damaged = inspect([check, { ...attestation, round: { ...round, dispositions } }]);
    assert.match(damaged.problems.find(problem => problem.severity === 'error')?.message, /invalid or duplicate finding dispositions/);
  }

  for (const [rows, error] of [
    [[attestation, check], /check reference/],
    [[check, { ...attestation, reviewer: BUILDER }], /attestation/],
    [[check, { ...attestation, roleVersion: 0 }], /attestation/],
    [[check, { ...attestation, roundBuilders: [REVIEWER] }], /attestation/],
    [[check, { ...attestation, roundBuilders: ['cursor/auto/high'] }], /participant/],
    [[check, attestation, { ...audit, roundBuilders: ['cursor/auto/high'] }], /participant/],
    [[check, attestation, { ...attestation, id: 'ev_replay_000003' }], /duplicate round/],
    [[{ ...check, timedOut: true }, attestation], /check reference/],
    [[{ ...check, changedDuringRun: true }, attestation], /check reference/]
  ]) {
    assert.match(inspect(rows).problems.find(problem => problem.severity === 'error').message, error);
  }
});


test('the shared round report retains dissent and compares findings in the same work and stage', () => {
  const { formatRound } = require('../lib/council');
  const current = {
    id: 'round-b', workId: 'csv', base, stage: 'harden', mode: 'deep',
    assessments: [{ perspective: 1, verdict: 'pass' }, { perspective: 2, verdict: 'fail' }, { perspective: 3, verdict: 'pass' }],
    dispositions: [
      { id: 'new-disclosure', status: 'accepted' }, { id: 'missed-regression', status: 'accepted' },
      { id: 'closed-disclosure', status: 'resolved' }, { id: 'coverage-gap', status: 'unverified' },
      { id: 'false-alarm', status: 'dismissed' }
    ]
  };
  const prior = {
    ...current, id: 'round-a',
    dispositions: [{ id: 'missed-regression', status: 'accepted' }, { id: 'closed-disclosure', status: 'accepted' }]
  };
  assert.deepEqual(formatRound({ round: current }, [
    { round: prior }, { round: { ...current, stage: 'review' } }, { kind: 'verify' }
  ]), [
    'Round round-b (deep): perspective 1 pass, perspective 2 fail, perspective 3 pass.',
    'new: new-disclosure',
    'recurring: missed-regression',
    'resolved: closed-disclosure',
    'unverified: coverage-gap',
    'dismissed: false-alarm'
  ]);
});
